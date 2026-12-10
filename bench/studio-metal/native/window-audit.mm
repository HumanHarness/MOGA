#import <AppKit/AppKit.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
#import <mach/mach_time.h>
#import <sys/sysctl.h>
#include <vector>
#include <cstring>
#include <cmath>

static double wallTime() { return NSDate.date.timeIntervalSince1970; }
static double machSeconds(uint64_t ticks) {
    static mach_timebase_info_data_t info = [] {
        mach_timebase_info_data_t t;
        mach_timebase_info(&t);
        return t;
    }();
    return double(ticks) * info.numer / info.denom / 1e9;
}
static void fail(NSString *s) {
    fprintf(stderr, "%s\n", s.UTF8String);
    exit(1);
}

@interface Audit : NSObject <SCStreamOutput, SCStreamDelegate>
@property NSString *config, *result;
@property SCStream *stream;
@property dispatch_queue_t samples;
@property NSMutableArray *events;
@property double offset, ready, deadline;
@property pid_t pid;
@property CGWindowID windowID;
@property BOOL stopping;
@property CGRect stage;
@property NSMutableArray *visibility;
@property NSNumber *display;
@property NSDictionary *windowBounds, *obstruction;
@end

@implementation Audit {
    std::vector<uint8_t> previous;
    size_t oldWidth, oldHeight;
}

- (void)stream:(SCStream *)stream didOutputSampleBuffer:(CMSampleBufferRef)b ofType:(SCStreamOutputType)type {
    @autoreleasepool {
        if (type != SCStreamOutputTypeScreen || !CMSampleBufferIsValid(b))
            return;
        NSArray *attachments = (__bridge NSArray *)CMSampleBufferGetSampleAttachmentsArray(b, false);
        NSDictionary *info = attachments.firstObject;
        NSNumber *status = info[SCStreamFrameInfoStatus], *stamp = info[SCStreamFrameInfoDisplayTime];
        NSArray *dirty = info[SCStreamFrameInfoDirtyRects];
        NSMutableDictionary *e =
            [@{@"status" : status ?: @(-1), @"dirtyRects" : dirty ? @(dirty.count) : NSNull.null} mutableCopy];
        if (stamp.unsignedLongLongValue) {
            e[@"mach"] = stamp;
            e[@"wall"] = @(self.offset + machSeconds(stamp.unsignedLongLongValue));
        }
        CVPixelBufferRef image = CMSampleBufferGetImageBuffer(b);
        if (status && status.integerValue == SCFrameStatusComplete && image &&
            CVPixelBufferGetPixelFormatType(image) == kCVPixelFormatType_32BGRA &&
            CVPixelBufferLockBaseAddress(image, kCVPixelBufferLock_ReadOnly) == kCVReturnSuccess) {
            size_t w = CVPixelBufferGetWidth(image), h = CVPixelBufferGetHeight(image);
            size_t stride = CVPixelBufferGetBytesPerRow(image), rowBytes = w * 4;
            const uint8_t *base = (const uint8_t *)CVPixelBufferGetBaseAddress(image);
            if (base && w && h && stride >= rowBytes) {
                bool comparable = (oldWidth == w && oldHeight == h);
                bool changed = false;
                previous.resize(h * rowBytes);
                for (size_t y = 0; y < h; ++y) {
                    uint8_t *prev = previous.data() + y * rowBytes;
                    const uint8_t *row = base + y * stride;
                    if (comparable && !changed && memcmp(prev, row, rowBytes))
                        changed = true;
                    memcpy(prev, row, rowBytes);
                }
                NSMutableArray *grid = [NSMutableArray array];
                for (size_t j = 0; j < 9; ++j)
                    for (size_t i = 0; i < 16; ++i) {
                        unsigned sums[3] = {};
                        unsigned count = 0;
                        for (size_t y = j * h / 9; y < (j + 1) * h / 9; ++y)
                            for (size_t x = i * w / 16; x < (i + 1) * w / 16; ++x) {
                                const uint8_t *px = base + y * stride + x * 4;
                                for (int k = 0; k < 3; k++)
                                    sums[k] += px[2 - k];
                                ++count;
                            }
                        for (int k = 0; k < 3; k++)
                            [grid addObject:@(sums[k] / count)];
                    }
                e[@"rgbGrid"] = grid;
                oldWidth = w;
                oldHeight = h;
                e[@"changed"] = comparable ? @(changed) : NSNull.null;
            }
            CVPixelBufferUnlockBaseAddress(image, kCVPixelBufferLock_ReadOnly);
        }
        [self.events addObject:e];
    }
}

- (void)finish:(NSError *)error {
    // Stop completion runs after capture is stopped. Drain the serial output queue before reading its rows.
    double end = wallTime();
    dispatch_sync(self.samples, ^{
      NSDictionary *out = @{
          @"config" : self.config,
          @"pid" : @(self.pid),
          @"window" : @(self.windowID),
          @"obstruction" : self.obstruction ?: @{},
          @"visibility" : self.visibility,
          @"windowBounds" : self.windowBounds ?: @{},
          @"streamReadyWall" : @(self.ready),
          @"streamEndWall" : @(end),
          @"machToWallOffset" : @(self.offset),
          @"streamError" : error.localizedDescription ?: NSNull.null,
          @"events" : self.events
      };
      NSData *data = [NSJSONSerialization dataWithJSONObject:out options:0 error:nil];
      if (!data || fwrite(data.bytes, 1, data.length, stdout) != data.length || fflush(stdout))
          exit(1);
    });
    exit(error ? 1 : 0);
}
- (void)stream:(SCStream *)stream didStopWithError:(NSError *)error {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (!self.stopping) {
          self.stopping = YES;
          [self finish:error];
      }
    });
}
- (void)checkEnd {
    if (self.stopping)
        return;
    [self.visibility addObject:@[ @(wallTime()), @([self uncovered]) ]];
    BOOL expired = machSeconds(mach_absolute_time()) > self.deadline;
    if (expired || [NSFileManager.defaultManager fileExistsAtPath:self.result]) {
        self.stopping = YES;
        NSError *timeout = expired ? [NSError errorWithDomain:@"WindowAuditTimeout" code:1 userInfo:nil] : nil;
        [self.stream stopCaptureWithCompletionHandler:^(NSError *err) {
          dispatch_async(dispatch_get_main_queue(), ^{
            [self finish:err ?: timeout];
          });
        }];
        return;
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 60), dispatch_get_main_queue(), ^{
      [self checkEnd];
    });
}
- (void)attach:(SCDisplay *)display {
    SCContentFilter *filter = [[SCContentFilter alloc] initWithDisplay:display excludingWindows:@[]];
    SCStreamConfiguration *c = [SCStreamConfiguration new];
    CGRect crop = CGRectOffset(self.stage, -display.frame.origin.x, -display.frame.origin.y);
    c.sourceRect = crop;
    c.width = 174;
    c.height = 98;
    c.pixelFormat = kCVPixelFormatType_32BGRA;
    c.showsCursor = NO;
    c.ignoreShadowsSingleWindow = YES;
    c.capturesAudio = NO;
    c.queueDepth = 3;
    c.minimumFrameInterval = kCMTimeZero;
    self.stream = [[SCStream alloc] initWithFilter:filter configuration:c delegate:self];
    NSError *error = nil;
    if (![self.stream addStreamOutput:self
                                 type:SCStreamOutputTypeScreen
                   sampleHandlerQueue:self.samples
                                error:&error])
        fail(error.description);
    [self.stream startCaptureWithCompletionHandler:^(NSError *err) {
      if (err)
          fail(err.description);
      dispatch_async(dispatch_get_main_queue(), ^{
        self.ready = wallTime();
        [self checkEnd];
      });
    }];
}

- (BOOL)uncovered {
    NSArray *list = CFBridgingRelease(CGWindowListCopyWindowInfo(
        kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
    for (NSDictionary *w in list) {
        CGRect bounds;
        if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)w[(id)kCGWindowBounds], &bounds))
            return NO;
        if ([w[(id)kCGWindowNumber] unsignedIntValue] == self.windowID) {
            self.windowBounds = w[(id)kCGWindowBounds];
            return [w[(id)kCGWindowOwnerPID] intValue] == self.pid && CGRectContainsRect(bounds, self.stage);
        }
        NSString *bundle =
            [NSRunningApplication runningApplicationWithProcessIdentifier:[w[(id)kCGWindowOwnerPID] intValue]]
                .bundleIdentifier;
        // WindowServer lists empty, display-sized Dock / Notification Center containers.
        // Check the actual display samples against both parked window screenshots as well.
        if (([bundle isEqual:@"com.apple.dock"] || [bundle isEqual:@"com.apple.notificationcenterui"]) &&
            [w[(id)kCGWindowLayer] intValue] > 0 && [w[(id)kCGWindowMemoryUsage] longLongValue] <= 4096 &&
            CGRectEqualToRect(bounds, CGDisplayBounds(self.display.unsignedIntValue)))
            continue;
        if ([w[(id)kCGWindowAlpha] doubleValue] > 0 && CGRectIntersectsRect(bounds, self.stage)) {
            self.obstruction = @{
                @"pid" : w[(id)kCGWindowOwnerPID],
                @"window" : w[(id)kCGWindowNumber],
                @"layer" : w[(id)kCGWindowLayer],
                @"bounds" : w[(id)kCGWindowBounds]
            };
            return NO;
        }
    }
    return NO;
}
- (void)findWindow {
    if (machSeconds(mach_absolute_time()) >= self.deadline)
        fail(@"Studio GPU view was never mounted");
    NSString *path = [self.config.stringByDeletingLastPathComponent stringByAppendingPathComponent:@"window.json"];
    NSData *data = [NSData dataWithContentsOfFile:path];
    if (!data) {
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_MSEC * 70), dispatch_get_main_queue(), ^{
          [self findWindow];
        });
        return;
    }
    NSDictionary *w = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    NSArray *box = w[@"stage"];
    self.stage =
        CGRectMake([box[0] doubleValue], [box[1] doubleValue], [box[2] doubleValue], [box[3] doubleValue]);
    self.pid = [w[@"pid"] intValue];
    self.windowID = [w[@"window"] unsignedIntValue];
    self.display = w[@"display"];
    self.visibility = [NSMutableArray array];
    [SCShareableContent getShareableContentExcludingDesktopWindows:YES
                                               onScreenWindowsOnly:YES
                                                 completionHandler:^(SCShareableContent *content, NSError *error) {
                                                   dispatch_async(dispatch_get_main_queue(), ^{
                                                     if (error)
                                                         fail(error.description);
                                                     for (SCDisplay *display in content.displays)
                                                         if (display.displayID == self.display.unsignedIntValue) {
                                                             [self attach:display];
                                                             return;
                                                         }
                                                     fail(@"target display unavailable");
                                                   });
                                                 }];
}
@end

int main(int argc, const char **argv) {
    @autoreleasepool {
        if (argc != 2)
            fail(@"usage: window-audit ABSOLUTE_RUN_DIRECTORY > audit.json");
        NSString *dir = [NSString stringWithUTF8String:argv[1]];
        if (!dir.absolutePath)
            fail(@"expected absolute run directory");
        if (!CGPreflightScreenCaptureAccess())
            fail(@"screen recording permission is unavailable for this process");
        Audit *audit = [Audit new];
        audit.config = [dir stringByAppendingPathComponent:@"config.json"];
        audit.result = [dir stringByAppendingPathComponent:@"result.json"];
        if ([NSFileManager.defaultManager fileExistsAtPath:audit.result])
            fail(@"result already exists; pass a fresh trial directory");
        audit.samples = dispatch_queue_create("moga.window-audit.samples", DISPATCH_QUEUE_SERIAL);
        audit.events = [NSMutableArray array];
        double before = machSeconds(mach_absolute_time());
        double epoch = wallTime();
        audit.offset = epoch - (before + machSeconds(mach_absolute_time())) / 2.;
        audit.deadline = before + 120.;
        // Also bound an OS request that never invokes its enumeration/start/stop completion.
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 125 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
          fail(@"timed out waiting for WindowServer capture response");
        });
        [audit findWindow];
        dispatch_main();
    }
}
