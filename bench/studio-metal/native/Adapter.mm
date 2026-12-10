// Linked only into the NSH development host built for this experiment.
#import "Preview.h"
#import <QuartzCore/QuartzCore.h>
#include <cmath>

extern "C" void *fixture_open(const char *scene);
extern "C" void fixture_plan(void *, int64_t frame, FramePlan *);
extern "C" void fixture_close(void *);
extern "C" void moga_trial_clock(uint64_t key, uint32_t node, double seconds);

static double wall() { return NSDate.date.timeIntervalSince1970; }
static NSDictionary *readJSON(NSString *path) {
    NSData *bytes = [NSData dataWithContentsOfFile:path];
    return bytes ? [NSJSONSerialization JSONObjectWithData:bytes options:0 error:nil] : nil;
}
static void save(id object, NSString *path) {
    NSError *error = nil;
    NSData *bytes = [NSJSONSerialization dataWithJSONObject:object options:0 error:&error];
    if (![bytes writeToFile:path options:NSDataWritingAtomic error:&error]) {
        NSLog(@"fixture write failed %@", error);
        exit(1);
    }
}
static WKWebView *findWeb(NSView *root) {
    if ([root isKindOfClass:WKWebView.class])
        return (WKWebView *)root;
    for (NSView *child in root.subviews) {
        WKWebView *found = findWeb(child);
        if (found)
            return found;
    }
    return nil;
}

@interface MogaTrial : NSObject <MTKViewDelegate>
@property(weak) NSView *surface;
@property NSString *dir;
@property NSDictionary *config, *initialVideo, *finalVideo, *page;
@property NSArray *heldPTS, *initialPTS;
@property NSMutableArray *ticks, *presents;
@property CADisplayLink *clock;
@property NSTimer *timer;
@property MTKView *metal;
@property VideoStage *videos;
@property CodeLayer *code;
@property void *engine;
@property uint64_t key;
@property uint32_t node;
@property NSUInteger phase;
@property NSInteger lastFrame, hz;
@property NSNumber *screen;
@property BOOL native, pageBusy, visible, sought;
@property double readySince, start, epoch, end, nextCheck;
@end

@implementation MogaTrial
- (NSString *)path:(NSString *)name {
    return [self.dir stringByAppendingPathComponent:name];
}
- (void)stop {
    [self.timer invalidate];
    [self.clock invalidate];
    self.timer = nil;
    self.clock = nil;
    if (self.engine) {
        fixture_close(self.engine);
        self.engine = nullptr;
    }
}
- (void)fail:(NSString *)message {
    save(@{@"error" : message}, [self path:@"failure.json"]);
    [self stop];
}
- (void)event:(double)t {
    moga_trial_clock(self.key, self.node, t);
}
- (BOOL)setup {
    NSView *v = self.surface;
    NSWindow *w = v.window;
    if (!w || v.bounds.size.width < 100 || v.bounds.size.height < 100)
        return NO;
    [NSApp activateIgnoringOtherApps:YES];
    [w makeKeyAndOrderFront:nil];
    [w orderFrontRegardless];
    self.native = [self.config[@"mode"] isEqual:@"native"];
    self.screen = w.screen.deviceDescription[@"NSScreenNumber"];
    self.hz = w.screen.maximumFramesPerSecond;
    self.visible = YES;
    self.lastFrame = -1;
    self.ticks = [NSMutableArray new];
    self.presents = [NSMutableArray new];
    NSRect stage = [w convertRectToScreen:[v convertRect:v.bounds toView:nil]];
    CGFloat top = NSMaxY(NSScreen.screens.firstObject.frame);
    save(@{
        @"pid" : @(getpid()),
        @"window" : @(w.windowNumber),
        @"display" : self.screen,
        @"hz" : @(self.hz),
        @"scale" : @(w.backingScaleFactor),
        @"stage" : @[ @(stage.origin.x), @(top - NSMaxY(stage)), @(stage.size.width), @(stage.size.height) ]
    },
         [self path:@"window.json"]);
    if (self.native) {
        NSString *project = self.config[@"project"];
        NSString *scene = [[project stringByAppendingPathComponent:@"compositions"]
            stringByAppendingPathComponent:[self.config[@"scene"] stringByAppendingPathExtension:@"json"]];
        self.engine = fixture_open(scene.fileSystemRepresentation);
        if (!self.engine) {
            [self fail:@"unsupported composition"];
            return NO;
        }
        NSDictionary *library = readJSON([project stringByAppendingPathComponent:@"library/media.json"]);
        NSMutableArray *paths = [NSMutableArray new];
        for (NSDictionary *layer in readJSON(scene)[@"elements"]) {
            if (![layer[@"type"] isEqual:@"video"])
                continue;
            NSString *ref = layer[@"props"][@"src"];
            [paths
                addObject:[project stringByAppendingPathComponent:library[[ref substringFromIndex:6]][@"path"]]];
        }
        self.metal = [[MTKView alloc] initWithFrame:v.bounds device:MTLCreateSystemDefaultDevice()];
        self.metal.delegate = self;
        self.metal.paused = YES;
        self.metal.enableSetNeedsDisplay = NO;
        self.metal.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        [v addSubview:self.metal];
        self.metal.drawableSize =
            CGSizeMake(v.bounds.size.width * w.backingScaleFactor, v.bounds.size.height * w.backingScaleFactor);
        FramePlan plan;
        fixture_plan(self.engine, 1560, &plan);
        NSError *err = nil;
        self.videos = [[VideoStage alloc] initWithView:self.metal
                                                 media:paths
                                               initial:plan
                                             colorMode:@"page"
                                                 error:&err];
        if (!self.videos) {
            [self fail:err.description ?: @"no video stage"];
            return NO;
        }
        if (plan.camera.active) {
            self.code = [[CodeLayer alloc] initWithFrame:v.bounds
                                                    base:[NSURL URLWithString:self.config[@"overlay"]]];
            self.code.view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
            [v addSubview:self.code.view positioned:NSWindowAbove relativeTo:self.metal];
        }
        self.clock = [w.screen displayLinkWithTarget:self selector:@selector(draw:)];
        self.clock.preferredFrameRateRange = CAFrameRateRangeMake(self.hz, self.hz, self.hz);
        [self.clock addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
    }
    self.phase = 1;
    return YES;
}
- (void)draw:(CADisplayLink *)link {
    // draw resets MTKView.currentDrawable after its delegate returns.
    [self.metal draw];
}
- (void)mtkView:(MTKView *)view drawableSizeWillChange:(CGSize)size {
}
- (void)drawInMTKView:(MTKView *)view {
    CADisplayLink *link = self.clock;
    BOOL playing = self.phase == 2;
    double elapsed = link.targetTimestamp - self.start;
    if (playing && (elapsed < 0 || elapsed >= 6))
        return;
    int64_t n = playing ? 1560 + (int64_t)floor(elapsed * 60) : self.phase == 3 ? 1920 : 1560;
    if (playing && n == self.lastFrame)
        return;
    if (!playing && link.timestamp < self.nextCheck)
        return;
    self.nextCheck = link.timestamp + 1. / 60;
    FramePlan plan;
    fixture_plan(self.engine, n, &plan);
    if (self.code)
        [self.code show:plan.camera];
    double pts[4];
    double t = n / 60.;
    BOOL ok = [self.videos draw:plan
                            pts:pts
                      onPresent:^(double when) {
                        if (playing && when > 0)
                            dispatch_async(dispatch_get_main_queue(), ^{
                              [self.presents addObject:@{@"t" : @(t), @"wall" : @(when + self.epoch)}];
                            });
                      }];
    if (!ok)
        return;
    NSArray *samples = @[ @(pts[0]), @(pts[1]), @(pts[2]), @(pts[3]) ];
    if (playing) {
        self.lastFrame = n;
        [self.ticks addObject:@{@"t" : @(t), @"frame" : @(n), @"wall" : @(wall()), @"pts" : samples}];
        [self event:t];
    } else {
        self.heldPTS = samples;
        if (!self.readySince && pts[0] >= 0 && pts[1] >= 0 && pts[2] >= 0 && pts[3] >= 0 &&
            (!self.code || [self.code.diagnostics[@"last"] isKindOfClass:NSDictionary.class])) {
            self.readySince = CACurrentMediaTime();
            if (self.phase == 1)
                [self event:-4];
        }
    }
}
- (void)inspectPage {
    WKWebView *wk = findWeb(self.surface);
    if (!wk || self.pageBusy)
        return;
    self.pageBusy = YES;
    // Read the large playback arrays just once, after playback and the final seek.
    BOOL final = self.phase == 3;
    NSString *js = final ? @"window.fixtureReport"
                         : @"window.fixtureReport && ({scene:fixtureReport.scene,held:fixtureReport.held})";
    [wk evaluateJavaScript:js
         completionHandler:^(id report, NSError *err) {
           self.pageBusy = NO;
           if (![report isKindOfClass:NSDictionary.class] || ![report[@"scene"] isEqual:self.config[@"scene"]])
               return;
           if (self.phase == 1 && !self.sought) {
               self.sought = YES;
               [self event:-3];
           }
           NSDictionary *held = [report[@"held"] lastObject];
           if ([held[@"t"] doubleValue] != (final ? 32 : 26))
               return;
           if (!self.readySince)
               self.readySince = CACurrentMediaTime();
           if (final)
               self.page = report;
         }];
}
- (BOOL)shot:(NSString *)name {
    NSTask *task = [NSTask new];
    task.executableURL = [NSURL fileURLWithPath:@"/usr/sbin/screencapture"];
    task.arguments = @[ @"-x", @"-o", @"-l", @(self.surface.window.windowNumber).stringValue, [self path:name] ];
    if (![task launchAndReturnError:nil])
        return NO;
    [task waitUntilExit];
    return task.terminationStatus == 0;
}
- (void)step {
    if (!self.surface) {
        [self fail:@"NSH removed the trial surface"];
        return;
    }
    if (!self.phase) {
        [self setup];
        return;
    }
    NSWindow *w = self.surface.window;
    if (![self.screen isEqual:w.screen.deviceDescription[@"NSScreenNumber"]] ||
        w.screen.maximumFramesPerSecond != self.hz) {
        [self fail:@"display ID or refresh rate changed"];
        return;
    }
    double now = CACurrentMediaTime();
    if (self.phase != 2 && !self.native && now >= self.nextCheck) {
        self.nextCheck = now + .13;
        [self inspectPage];
    }
    if (self.phase == 1 && self.readySince && now - self.readySince >= 1.4) {
        if (![self shot:@"start.png"]) {
            [self fail:@"start screenshot"];
            return;
        }
        self.initialPTS = self.heldPTS;
        self.initialVideo = self.videos.diagnostics;
        self.epoch = wall() - CACurrentMediaTime();
        self.start = CACurrentMediaTime();
        self.phase = 2;
        [self event:-1];
        return;
    }
    if (self.phase == 2) {
        self.visible &= (w.occlusionState & NSWindowOcclusionStateVisible) != 0;
        if (now - self.start < 6)
            return;
        self.phase = 3;
        self.end = now;
        self.readySince = 0;
        self.finalVideo = self.videos.diagnostics;
        [self event:-2];
        return;
    }
    if (self.phase == 3 && self.readySince && now - self.readySince >= 1.4 && (self.native || self.page)) {
        if (![self shot:@"end.png"]) {
            [self fail:@"end screenshot"];
            return;
        }
        save(@{
            @"wallStart" : @(self.epoch + self.start),
            @"wallEnd" : @(self.epoch + self.start + 6),
            @"visible" : @(self.visible),
            @"screenScale" : @(w.backingScaleFactor),
            @"device" : self.metal.device.name ?: @"Studio WKWebView",
            @"ticks" : self.ticks,
            @"presents" : self.presents,
            @"page" : self.page ?: @{},
            @"code" : self.code.diagnostics ?: @{},
            @"startPTS" : self.initialPTS ?: @[],
            @"endPTS" : self.heldPTS ?: @[],
            @"video" : self.videos.diagnostics ?: @{},
            @"videoAtStart" : self.initialVideo ?: @{},
            @"videoAtEnd" : self.finalVideo ?: @{}
        },
             [self path:@"result.json"]);
        [self stop];
    }
}
@end

extern "C" void moga_trial_mount(const void *nsview, uint64_t key, uint32_t node) {
    const char *path = getenv("MOGA_STUDIO_TRIAL");
    if (!path)
        return;
    MogaTrial *trial = [MogaTrial new];
    trial.surface = (__bridge NSView *)nsview;
    trial.key = key;
    trial.node = node;
    trial.dir = [NSString stringWithUTF8String:path];
    trial.config = readJSON([trial path:@"config.json"]);
    trial.timer = [NSTimer scheduledTimerWithTimeInterval:.025
                                                  repeats:YES
                                                    block:^(NSTimer *) {
                                                      [trial step];
                                                    }];
}
