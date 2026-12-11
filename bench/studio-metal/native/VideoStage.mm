#import "Preview.h"
#import <AVFoundation/AVFoundation.h>
#import <CoreImage/CoreImage.h>
#import <QuartzCore/CAMetalLayer.h>
#include <algorithm>
#include <cmath>

namespace {
constexpr int projectFPS = 60;
constexpr NSUInteger frameLimit = 5;
int64_t targetFrame(double seconds) { return std::max<int64_t>(0, std::floor(seconds * projectFPS + 1e-6)); }
NSError *stageError(NSString *message) {
    return [NSError errorWithDomain:@"MetalPreview.VideoStage"
                               code:1
                           userInfo:@{NSLocalizedDescriptionKey : message}];
}
NSString *fourCC(OSType code) {
    return [NSString stringWithFormat:@"%c%c%c%c", (int)(code >> 24), (int)(code >> 16 & 255),
                                      (int)(code >> 8 & 255), (int)(code & 255)];
}
} // namespace

@interface VideoSample : NSObject {
  @public
    CVPixelBufferRef pixels;
    double pts;
    int64_t frame;
}
@end
@implementation VideoSample
- (void)dealloc {
    if (pixels)
        CVPixelBufferRelease(pixels);
}
@end

// Each queue owns its AVAssetReader. The monitor protects only published frames and counters.
// No asset access, decompression, Metal work or dispatch_sync takes place under that lock.
@interface VideoSource : NSObject
- (instancetype)initWithPath:(NSString *)path;
- (VideoSample *)selectTime:(double)t;
- (NSDictionary *)diagnostics;
@end

@implementation VideoSource {
    NSString *_path;
    dispatch_queue_t _queue;
    AVURLAsset *_asset;
    AVAssetTrack *_track;
    AVAssetReader *_reader;
    AVAssetReaderTrackOutput *_output;
    CMTime _origin, _mediaStart;
    NSMutableArray<VideoSample *> *_frames;
    int64_t _target;
    NSUInteger _generation, _readerGeneration, _decoded, _surfaceCount, _peak;
    NSString *_format, *_transfer, *_primaries, *_matrix, *_failure;
    double _firstPTS;
    BOOL _busy, _eof;
}
- (instancetype)initWithPath:(NSString *)path {
    if ((self = [super init])) {
        _path = [path copy];
        _queue = dispatch_queue_create("preview.video.reader", DISPATCH_QUEUE_SERIAL);
        _frames = [NSMutableArray new];
        _generation = 1;
        _target = -1;
        _origin = kCMTimeInvalid;
        _firstPTS = -1;
    }
    return self;
}

- (BOOL)openAt:(int64_t)target error:(NSError **)error {
    [_reader cancelReading];
    if (!_track) {
        _asset = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:_path]
                                     options:@{AVURLAssetPreferPreciseDurationAndTimingKey : @YES}];
        // Synchronous metadata access is confined to this source's serial worker.
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        _track = [_asset tracksWithMediaType:AVMediaTypeVideo].firstObject;
        _mediaStart = kCMTimeZero;
        for (AVAssetTrackSegment *segment in _track.segments) {
            if (!segment.empty) {
                _mediaStart = segment.timeMapping.target.start;
                break;
            }
        }
#pragma clang diagnostic pop
        if (!_track) {
            *error = stageError(@"Missing video track");
            return NO;
        }
    }
    _reader = [[AVAssetReader alloc] initWithAsset:_asset error:error];
    if (!_reader)
        return NO;
    NSDictionary *settings = @{
        (__bridge NSString *)
        kCVPixelBufferPixelFormatTypeKey : @(kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange),
        (__bridge NSString *)kCVPixelBufferIOSurfacePropertiesKey : @{},
        (__bridge NSString *)kCVPixelBufferMetalCompatibilityKey : @YES
    };
    _output = [[AVAssetReaderTrackOutput alloc] initWithTrack:_track outputSettings:settings];
    _output.alwaysCopiesSampleData = NO;
    if (![_reader canAddOutput:_output]) {
        *error = stageError(@"Cannot attach x420 output");
        return NO;
    }
    [_reader addOutput:_output];
    // Establish the actual first sample PTS once before seeking. A short lead-in also
    // keeps an AVFoundation-clipped first sample out of the target frame's time bin.
    // AVAssetReader can synthesize a pixel buffer for a leading empty edit.
    // Learn the footage origin from the first media sample, excluding that gap.
    CMTime readStart = _mediaStart;
    if (CMTIME_IS_NUMERIC(_origin) && target > 0) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        double end = CMTimeGetSeconds(CMTimeRangeGetEnd(_track.timeRange));
#pragma clang diagnostic pop
        double wanted = CMTimeGetSeconds(_origin) + double(target) / projectFPS;
        double start = std::max(0.0, std::min(wanted, end) - 0.25);
        readStart = CMTimeMaximum(_mediaStart, CMTimeMakeWithSeconds(start, 60000));
    }
    if (CMTimeCompare(readStart, kCMTimeZero) > 0)
        _reader.timeRange = CMTimeRangeMake(readStart, kCMTimePositiveInfinity);
    if ([_reader startReading])
        return YES;
    *error = _reader.error ?: stageError(@"Reader failed to start");
    return NO;
}
- (void)trim {
    while (_frames.count >= 2 && _frames[1]->frame <= _target)
        [_frames removeObjectAtIndex:0];
}
- (VideoSample *)selectTime:(double)t {
    int64_t wanted = targetFrame(t);
    @synchronized(self) {
        if (_target >= 0 && (wanted < _target || wanted > _target + projectFPS)) {
            ++_generation;
            _eof = NO;
            [_frames removeAllObjects];
        }
        _target = wanted;
        [self trim];
        if (!_busy && !_failure && !_eof && _frames.count < frameLimit) {
            _busy = YES;
            dispatch_async(_queue, ^{
              [self fill];
            });
        }
        VideoSample *oldest = _frames.firstObject;
        return oldest && oldest->frame <= wanted ? oldest : nil;
    }
}
- (void)fill {
    for (;;)
        @autoreleasepool {
            NSUInteger generation;
            int64_t target;
            @synchronized(self) {
                if (_frames.count >= frameLimit || _eof || _failure) {
                    _busy = NO;
                    return;
                }
                generation = _generation;
                target = _target;
            }
            NSError *error = nil;
            if (_readerGeneration != generation) {
                if (![self openAt:target error:&error]) {
                    @synchronized(self) {
                        _failure = error.localizedDescription ?: @"Reader failed";
                        _busy = NO;
                    }
                    return;
                }
                _readerGeneration = generation;
            }
            CMSampleBufferRef raw = [_output copyNextSampleBuffer];
            if (!raw) {
                NSString *failure = _reader.error.localizedDescription;
                @synchronized(self) {
                    if (generation != _generation)
                        continue;
                    _failure = failure;
                    _eof = YES;
                    _busy = NO;
                }
                return;
            }
            CMTime pts = CMSampleBufferGetPresentationTimeStamp(raw);
            CVPixelBufferRef pixels = CMSampleBufferGetImageBuffer(raw);
            if (!pixels || !CMTIME_IS_NUMERIC(pts)) {
                CFRelease(raw);
                continue;
            }
            BOOL first = !CMTIME_IS_NUMERIC(_origin);
            if (first)
                _origin = pts;
            VideoSample *sample = [VideoSample new];
            sample->pixels = CVPixelBufferRetain(pixels);
            sample->pts = CMTimeGetSeconds(pts);
            sample->frame = CMTimeConvertScale(CMTimeSubtract(pts, _origin), projectFPS,
                                               kCMTimeRoundingMethod_RoundHalfAwayFromZero)
                                .value;
            CFRelease(raw);
            BOOL surface = CVPixelBufferGetIOSurface(pixels) != NULL;
            @synchronized(self) {
                ++_decoded;
                if (surface)
                    ++_surfaceCount;
                if (first) {
                    _firstPTS = sample->pts;
                    _format = fourCC(CVPixelBufferGetPixelFormatType(pixels));
                    _transfer =
                        [CFBridgingRelease(CVBufferCopyAttachment(pixels, kCVImageBufferTransferFunctionKey, NULL))
                            description];
                    _primaries =
                        [CFBridgingRelease(CVBufferCopyAttachment(pixels, kCVImageBufferColorPrimariesKey, NULL))
                            description];
                    _matrix =
                        [CFBridgingRelease(CVBufferCopyAttachment(pixels, kCVImageBufferYCbCrMatrixKey, NULL))
                            description];
                }
                if (!surface) {
                    _failure = @"Decoded buffer has no IOSurface";
                    _busy = NO;
                    return;
                }
                if (generation != _generation)
                    continue;
                if (first && target > projectFPS / 2) {
                    _readerGeneration = 0;
                    continue;
                }
                [_frames addObject:sample];
                [self trim];
                _peak = std::max(_peak, _frames.count);
            }
        }
}
- (NSDictionary *)diagnostics {
    @synchronized(self) {
        return @{
            @"file" : _path.lastPathComponent,
            @"format" : _format ?: @"pending",
            @"transfer" : _transfer ?: @"unknown",
            @"primaries" : _primaries ?: @"unknown",
            @"matrix" : _matrix ?: @"unknown",
            @"firstPTS" : @(_firstPTS),
            @"decodedSamples" : @(_decoded),
            @"ioSurfaceSamples" : @(_surfaceCount),
            @"buffered" : @(_frames.count),
            @"peakBuffered" : @(_peak),
            @"eof" : @(_eof),
            @"error" : _failure ?: (id)NSNull.null
        };
    }
}
@end

// A decoded source frame can serve several 60 Hz frames. Reuse its local tile texture
// while still applying the current frame's rotation, scale, opacity and translation.
@interface PreviewTile : NSObject {
  @public
    id<MTLTexture> texture;
    VideoSample *sample;
    float w, h, radius, blur;
    double pixelScale, paddedW, paddedH;
}
@end
@implementation PreviewTile
@end

static NSString *const compositeMetal = @R"MSL(
#include <metal_stdlib>
using namespace metal;
struct Placement { float2 center, size, viewport; float angle, opacity; };
struct Vertex { float4 pos [[position]]; float2 uv; };
vertex Vertex tileVertex(uint id [[vertex_id]], constant Placement &p [[buffer(0)]]) {
    float2 uv = float2(id & 1u, id >> 1u);
    float2 v = (uv - 0.5f) * p.size;
    float c = cos(p.angle), s = sin(p.angle);
    float2 pt = p.center + float2(c*v.x - s*v.y, s*v.x + c*v.y);
    return { float4((pt / p.viewport - 0.5f) * float2(2,-2), 0, 1), uv };
}
fragment half4 tileFragment(Vertex in [[stage_in]], texture2d<half> color [[texture(0)]],
                            constant Placement &p [[buffer(0)]]) {
    constexpr sampler linearSample(filter::linear, address::clamp_to_edge);
    return color.sample(linearSample, in.uv) * half(p.opacity);
}
)MSL";

struct Placement {
    simd_float2 center, size, viewport;
    float angle, opacity;
};

// The v0.3.0 footage canvas on the measured browsers preserves encoded RGB values.
static bool isPagePQ(CVPixelBufferRef pixels) {
    if (CVPixelBufferGetPixelFormatType(pixels) != kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange)
        return false;
    auto has = [&](CFStringRef key, CFStringRef expected) {
        CFTypeRef value = CVBufferGetAttachment(pixels, key, nullptr);
        return value && CFEqual(value, expected);
    };
    return has(kCVImageBufferTransferFunctionKey, kCVImageBufferTransferFunction_SMPTE_ST_2084_PQ) &&
           has(kCVImageBufferColorPrimariesKey, kCVImageBufferColorPrimaries_ITU_R_2020) &&
           has(kCVImageBufferYCbCrMatrixKey, kCVImageBufferYCbCrMatrix_ITU_R_2020);
}

@implementation VideoStage {
    BOOL _pageColor;
    MTKView *_view;
    id<MTLCommandQueue> _commands;
    id<MTLRenderPipelineState> _composite;
    CIContext *_ci;
    CGColorSpaceRef _sRGB;
    CVMetalTextureCacheRef _textureCache;
    VideoSource *_sources[4];
    PreviewTile *_tiles[4];
    dispatch_semaphore_t _inFlight;
    uint64_t _gpuNanoseconds, _gpuTimed, _completed, _presented, _saturated;
    NSString *_renderError;
}
- (instancetype)initWithView:(MTKView *)view
                       media:(NSArray<NSString *> *)paths
                     initial:(FramePlan)plan
                   colorMode:(NSString *)colorMode
                       error:(NSError **)error {
    if (!(self = [super init]))
        return nil;
    if (!view.device || paths.count != 4) {
        if (error)
            *error = stageError(@"A Metal device and four media paths are required");
        return nil;
    }
    _pageColor = [colorMode isEqual:@"page"];
    if (colorMode && !_pageColor && ![colorMode isEqual:@"apple"]) {
        if (error)
            *error = stageError(@"colorMode must be apple or page");
        return nil;
    }
    _view = view;
    _sRGB = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    view.colorPixelFormat = MTLPixelFormatBGRA8Unorm;
    view.colorspace = _sRGB;
    _commands = [view.device newCommandQueue];
    if (!_commands ||
        CVMetalTextureCacheCreate(NULL, NULL, view.device, NULL, &_textureCache) != kCVReturnSuccess) {
        if (error)
            *error = stageError(@"Cannot create Metal command queue or Core Video texture cache");
        return nil;
    }
    if (@available(macOS 26.0, *)) {
        _ci = [CIContext contextWithMTLCommandQueue:_commands
                                            options:@{
                                                kCIContextCVMetalTextureCache : (__bridge id)_textureCache,
                                                kCIContextCacheIntermediates : @NO,
                                                kCIContextName : @"VideoStage PQ to SDR"
                                            }];
    } else {
        if (error)
            *error = stageError(@"The shared Core Image/Core Video texture cache requires macOS 26");
        return nil;
    }
    id<MTLLibrary> library = [view.device newLibraryWithSource:compositeMetal options:nil error:error];
    if (!library)
        return nil;
    MTLRenderPipelineDescriptor *pd = [MTLRenderPipelineDescriptor new];
    pd.vertexFunction = [library newFunctionWithName:@"tileVertex"];
    pd.fragmentFunction = [library newFunctionWithName:@"tileFragment"];
    MTLRenderPipelineColorAttachmentDescriptor *color = pd.colorAttachments[0];
    color.pixelFormat = view.colorPixelFormat;
    color.blendingEnabled = YES;
    color.sourceRGBBlendFactor = color.sourceAlphaBlendFactor = MTLBlendFactorOne;
    color.destinationRGBBlendFactor = color.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
    _composite = [view.device newRenderPipelineStateWithDescriptor:pd error:error];
    if (!_composite)
        return nil;
    _inFlight = dispatch_semaphore_create(2);
    for (int i = 0; i < 4; ++i) {
        _tiles[i] = [PreviewTile new];
        _sources[i] = [[VideoSource alloc] initWithPath:paths[i]];
        [_sources[i] selectTime:plan.source[i]];
    }
    return self;
}
- (void)dealloc {
    if (_textureCache)
        CFRelease(_textureCache);
    if (_sRGB)
        CGColorSpaceRelease(_sRGB);
}

- (BOOL)prepare:(PreviewTile *)cache
         sample:(VideoSample *)sample
           tile:(Tile)t
     pixelScale:(double)k
        command:(id<MTLCommandBuffer>)cmd {
    if (cache->sample == sample && cache->w == t.w && cache->h == t.h && cache->radius == t.radius &&
        cache->blur == t.blur && cache->pixelScale == k)
        return YES;
    // The transparent border carries the Gaussian tail across the rounded silhouette.
    double sigma = std::max(0.0, t.blur * k);
    double padding = std::ceil(4 * sigma);
    NSUInteger width = std::max(1.0, std::ceil(t.w * k + 2 * padding));
    NSUInteger height = std::max(1.0, std::ceil(t.h * k + 2 * padding));
    if (cache->texture.width != width || cache->texture.height != height) {
        MTLTextureDescriptor *d = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm
                                                                                     width:width
                                                                                    height:height
                                                                                 mipmapped:NO];
        d.storageMode = MTLStorageModePrivate;
        d.usage = MTLTextureUsageShaderRead | MTLTextureUsageShaderWrite | MTLTextureUsageRenderTarget;
        cache->texture = [_view.device newTextureWithDescriptor:d];
    }
    cache->sample = nil;
    if (!cache->texture) {
        @synchronized(self) {
            _renderError = @"Cannot allocate SDR tile texture";
        }
        return NO;
    }
    CGRect rect = CGRectMake((width - t.w * k) * 0.5, (height - t.h * k) * 0.5, t.w * k, t.h * k);
    // For the page path Core Image still performs video-range expansion and the
    // attached YCbCr matrix. Interpret the resulting code values as sRGB before effects.
    NSDictionary *options = _pageColor && isPagePQ(sample->pixels)
                                ? @{kCIImageColorSpace : (__bridge id)_sRGB, kCIImageToneMapHDRtoSDR : @NO}
                                : @{kCIImageToneMapHDRtoSDR : @YES};
    CIImage *image = [CIImage imageWithCVPixelBuffer:sample->pixels options:options];
    CGRect src = image.extent;
    double cover = std::max(rect.size.width / src.size.width, rect.size.height / src.size.height);
    CGAffineTransform fit =
        CGAffineTransformMake(cover, 0, 0, cover, CGRectGetMidX(rect) - CGRectGetMidX(src) * cover,
                              CGRectGetMidY(rect) - CGRectGetMidY(src) * cover);
    image = [[image imageByApplyingTransform:fit] imageByCroppingToRect:rect];
    if (t.radius > 0) {
        CIImage *mask =
            [CIFilter filterWithName:@"CIRoundedRectangleGenerator"
                 withInputParameters:@{
                     kCIInputExtentKey : [CIVector vectorWithCGRect:rect],
                     kCIInputRadiusKey :
                         @(std::min(double(t.radius) * k, std::min(rect.size.width, rect.size.height) / 2)),
                     kCIInputColorKey : CIColor.whiteColor
                 }]
                .outputImage;
        image = [image imageByApplyingFilter:@"CISourceInCompositing"
                         withInputParameters:@{kCIInputBackgroundImageKey : mask}];
    }
    if (sigma > 0)
        image = [image imageByApplyingGaussianBlurWithSigma:sigma];
    CGRect bounds = CGRectMake(0, 0, width, height);
    // Explicit transparent underlay writes every texel, including the old texture's corners.
    image = [[image imageByCompositingOverImage:[CIImage imageWithColor:CIColor.clearColor]]
        imageByCroppingToRect:bounds];
    CIRenderDestination *dest = [[CIRenderDestination alloc] initWithMTLTexture:cache->texture commandBuffer:cmd];
    dest.flipped = YES;
    dest.alphaMode = CIRenderDestinationAlphaPremultiplied;
    dest.colorSpace = _sRGB;
    NSError *error = nil;
    if (![_ci startTaskToRender:image fromRect:bounds toDestination:dest atPoint:CGPointZero error:&error]) {
        @synchronized(self) {
            _renderError = error.localizedDescription ?: @"Core Image could not encode tile";
        }
        return NO;
    }
    cache->sample = sample;
    cache->w = t.w;
    cache->h = t.h;
    cache->blur = t.blur;
    cache->radius = t.radius;
    cache->pixelScale = k;
    cache->paddedW = width / k;
    cache->paddedH = height / k;
    return YES;
}

- (BOOL)draw:(FramePlan)plan pts:(double *)pts onPresent:(void (^)(double))present {
    VideoSample *selected[4];
    for (int i = 0; i < 4; ++i) {
        selected[i] = [_sources[i] selectTime:plan.source[i]];
        if (pts)
            pts[i] = -1;
    }
    if (dispatch_semaphore_wait(_inFlight, DISPATCH_TIME_NOW) != 0) {
        @synchronized(self) {
            ++_saturated;
        }
        return NO;
    }
    id<CAMetalDrawable> drawable = _view.currentDrawable;
    if (!drawable) {
        dispatch_semaphore_signal(_inFlight);
        return NO;
    }
    id<MTLCommandBuffer> cmd = [_commands commandBuffer];
    if (!cmd) {
        dispatch_semaphore_signal(_inFlight);
        return NO;
    }
    double width = drawable.texture.width, height = drawable.texture.height;
    double k = std::min(width / 3840.0, height / 2160.0);
    double dx = (width - 3840 * k) * 0.5, dy = (height - 2160 * k) * 0.5;
    NSMutableArray *held = [NSMutableArray new];
    BOOL ready[4] = {};
    for (int i = 0; i < 4; ++i) {
        Tile t = plan.tile[i];
        if (!selected[i] || t.w <= 0 || t.h <= 0 || t.opacity <= 0.001 || t.scale <= 0.001)
            continue;
        ready[i] = [self prepare:_tiles[i] sample:selected[i] tile:t pixelScale:k command:cmd];
        if (ready[i])
            [held addObject:selected[i]];
    }
    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture = drawable.texture;
    pass.colorAttachments[0].loadAction = MTLLoadActionClear;
    pass.colorAttachments[0].storeAction = MTLStoreActionStore;
    pass.colorAttachments[0].clearColor = MTLClearColorMake(0x18 / 255., 0x22 / 255., 0x32 / 255., 1);
    id<MTLRenderCommandEncoder> enc = [cmd renderCommandEncoderWithDescriptor:pass];
    [enc setRenderPipelineState:_composite];
    // Set a scissor for the project when the view has letterboxing.
    MTLScissorRect crop = {(NSUInteger)std::round(dx), (NSUInteger)std::round(dy),
                           (NSUInteger)std::round(width - dx) - (NSUInteger)std::round(dx),
                           (NSUInteger)std::round(height - dy) - (NSUInteger)std::round(dy)};
    [enc setScissorRect:crop];
    for (int i = 0; i < 4; ++i) {
        if (!ready[i])
            continue;
        Tile t = plan.tile[i];
        PreviewTile *cache = _tiles[i];
        Placement p = {{float(dx + t.x * k), float(dy + t.y * k)},
                       {float(cache->paddedW * k * t.scale), float(cache->paddedH * k * t.scale)},
                       {float(width), float(height)},
                       float(t.rotation * M_PI / 180.),
                       std::clamp(t.opacity, 0.f, 1.f)};
        [enc setVertexBytes:&p length:sizeof(p) atIndex:0];
        [enc setFragmentBytes:&p length:sizeof(p) atIndex:0];
        [enc setFragmentTexture:cache->texture atIndex:0];
        [enc drawPrimitives:MTLPrimitiveTypeTriangleStrip vertexStart:0 vertexCount:4];
        if (pts)
            pts[i] = selected[i]->pts;
    }
    [enc endEncoding];
    [drawable addPresentedHandler:^(id<MTLDrawable> shown) {
      double when = shown.presentedTime;
      @synchronized(self) {
          if (when > 0)
              ++self->_presented;
      }
      if (present)
          present(when);
    }];
    [cmd addCompletedHandler:^(id<MTLCommandBuffer> done) {
      (void)[held count]; // retain all sampled IOSurfaces until GPU completion
      @synchronized(self) {
          ++self->_completed;
          if (done.status == MTLCommandBufferStatusError)
              self->_renderError = done.error.localizedDescription;
          if (done.GPUStartTime > 0 && done.GPUEndTime >= done.GPUStartTime) {
              self->_gpuNanoseconds += std::llround((done.GPUEndTime - done.GPUStartTime) * 1e9);
              ++self->_gpuTimed;
          }
      }
      dispatch_semaphore_signal(self->_inFlight);
    }];
    [cmd presentDrawable:drawable];
    [cmd commit];
    return YES;
}
- (NSDictionary *)diagnostics {
    NSMutableArray *streams = [NSMutableArray new];
    for (VideoSource *s : _sources)
        [streams addObject:[s diagnostics]];
    @synchronized(self) {
        return @{
            @"streams" : streams,
            @"readAheadLimitPerStream" : @(frameLimit),
            @"timebase" : @"60 fps footage bins relative to first decoded PTS; reported PTS is asset time",
            @"colorMode" : _pageColor ? @"page" : @"apple",
            @"color" : _pageColor ? @"PQ BT.2020 x420 encoded RGB as sRGB; Apple tone map for other tags"
                                  : @"Tagged x420 via CVMetalTextureCache and Core Image HDR-to-SDR, sRGB BGRA8 "
                                    @"tiles; premultiplied sRGB blend",
            @"hardwareDecodeConfirmed" : @NO,
            @"hardwareDecodeEvidence" : @"AVAssetReader does not expose its VT session",
            @"gpuSeconds" : @(_gpuNanoseconds * 1e-9),
            @"gpuTimedCommands" : @(_gpuTimed),
            @"completedCommands" : @(_completed),
            @"presentedDrawables" : @(_presented),
            @"gpuBackpressureDrops" : @(_saturated),
            @"renderError" : _renderError ?: (id)NSNull.null
        };
    }
}
@end
