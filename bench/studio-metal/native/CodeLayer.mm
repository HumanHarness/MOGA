#import "Preview.h"
#include <cmath>

@interface CodeLayer () <WKNavigationDelegate>
@end

@implementation CodeLayer {
    WKWebView *_view;
    BOOL _ready, _busy, _pending, _active;
    NSUInteger _generation, _submitted, _coalesced;
    Camera _latest;
    NSMutableArray *_receipts;
    NSString *_error;
    NSDictionary *_warmup;
}
@synthesize view = _view, ready = _ready;

- (instancetype)initWithFrame:(NSRect)frame base:(NSURL *)origin {
    if ((self = [super init])) {
        _receipts = [NSMutableArray new];
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        _view = [[WKWebView alloc] initWithFrame:frame configuration:config];
        // On macOS underPageBackgroundColor alone leaves the document's default backing white.
        [_view setValue:@NO forKey:@"drawsBackground"];
        _view.underPageBackgroundColor = NSColor.clearColor;
        _view.allowsMagnification = NO;
        _view.navigationDelegate = self;
        [_view loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"/metal-code.html"
                                                               relativeToURL:origin]]];
    }
    return self;
}

- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    // The module's load event precedes the asynchronous PMD/VMD loads. Warmup
    // returns only once a real model frame has been submitted by the author page.
    [self render:(Camera){0, -36, 7.3, 2.7, 39, 1} warmup:YES];
}

- (void)render:(Camera)c warmup:(BOOL)warmup {
    _busy = YES;
    NSUInteger generation = _generation;
    NSDictionary *params = @{@"yaw" : @(c.yaw), @"radius" : @(c.radius), @"lift" : @(c.lift), @"fov" : @(c.fov)};
    NSString *script =
        @"for(let i=0; typeof window.seek!=='function' && i<150; i++) await new Promise(r=>setTimeout(r,20));"
         "window.MOGA_CODE.t=t; window.MOGA_CODE.params=p;"
         "await window.seek(t,p); const m=window.mmdProbe;"
         "if(!m || m.t!==t || m.bones<=0 || !(m.triangles>0) || m.pose?.length!==4"
         " || !m.pose.every(Number.isFinite) || Object.keys(p).some(k=>m[k]!==p[k]))"
         " throw Error('Invalid MMD receipt at '+t); return m;";
    __weak CodeLayer *owner = self;
    [_view callAsyncJavaScript:script
                     arguments:@{@"t" : @(c.local), @"p" : params}
                       inFrame:nil
                inContentWorld:WKContentWorld.pageWorld
             completionHandler:^(id result, NSError *error) {
               CodeLayer *self = owner;
               if (!self)
                   return;
               self->_busy = NO;
               if (error || ![result isKindOfClass:NSDictionary.class]) {
                   self->_error = error.localizedDescription ?: @"Missing MMD receipt";
               } else {
                   NSMutableDictionary *row = [result mutableCopy];
                   row[@"wall"] = @(NSDate.date.timeIntervalSince1970);
                   if (warmup) {
                       self->_warmup = row;
                       self->_ready = YES;
                   } else {
                       [self->_receipts addObject:row];
                       if (self->_active && generation == self->_generation)
                           self->_view.hidden = NO;
                   }
               }
               [self drain];
             }];
}

- (void)drain {
    if (!_ready || _busy || !_pending || !_active)
        return;
    _pending = NO;
    ++_submitted;
    [self render:_latest warmup:NO];
}

- (void)show:(Camera)c {
    if (!c.active) {
        if (_active)
            ++_generation;
        _active = NO;
        _pending = NO;
        _view.hidden = YES;
        return;
    }
    if (!std::isfinite(c.local) || !std::isfinite(c.yaw) || !std::isfinite(c.radius) || !std::isfinite(c.lift) ||
        !std::isfinite(c.fov)) {
        _error = @"Non-finite camera";
        return;
    }
    if (_active && c.local == _latest.local && c.yaw == _latest.yaw && c.radius == _latest.radius &&
        c.lift == _latest.lift && c.fov == _latest.fov)
        return;
    _active = YES;
    if (_pending)
        ++_coalesced;
    _latest = c;
    _pending = YES;
    [self drain];
}

- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    _error = error.localizedDescription;
}
- (void)webView:(WKWebView *)view
    didFailProvisionalNavigation:(WKNavigation *)navigation
                       withError:(NSError *)error {
    _error = error.localizedDescription;
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    _ready = NO;
    _view.hidden = YES;
    _error = @"Overlay WebContent process terminated";
}

- (NSDictionary *)diagnostics {
    return @{
        @"ready" : @(_ready),
        @"inFlight" : @(_busy),
        @"pending" : @(_pending),
        @"submitted" : @(_submitted),
        @"coalesced" : @(_coalesced),
        @"warmup" : _warmup ?: NSNull.null,
        @"receipts" : [_receipts copy],
        @"last" : _receipts.lastObject ?: NSNull.null,
        @"error" : _error ?: @""
    };
}
@end
