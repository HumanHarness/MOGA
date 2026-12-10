#import <AppKit/AppKit.h>
#import <MetalKit/MetalKit.h>
#import <WebKit/WebKit.h>
typedef struct {
    float x, y, w, h, rotation, scale, radius, blur, opacity;
} Tile;
typedef struct {
    double local, yaw, radius, lift, fov;
    int active;
} Camera;
typedef struct {
    Tile tile[4];
    double source[4];
    Camera camera;
} FramePlan;
// Host provides device, target and a project path. Reader starts at the given project source times.
@interface VideoStage : NSObject
- (instancetype)initWithView:(MTKView *)view
                       media:(NSArray<NSString *> *)paths
                     initial:(FramePlan)plan
                   colorMode:(NSString *)colorMode
                       error:(NSError **)error;
// Four actually selected media PTS (seconds); -1 when unavailable. Do not block the UI waiting for the decoder.
- (BOOL)draw:(FramePlan)plan pts:(double *)pts onPresent:(void (^)(double presentedTime))present;
- (NSDictionary *)diagnostics;
@end
// Overlay is a transparent WKWebView over the Metal view. Page control renders the full composition in a
// WKWebView.
@interface CodeLayer : NSObject
- (instancetype)initWithFrame:(NSRect)frame base:(NSURL *)origin;
@property(readonly) WKWebView *view;
@property(readonly) BOOL ready;
- (void)show:(Camera)camera;
- (NSDictionary *)diagnostics;
@end
