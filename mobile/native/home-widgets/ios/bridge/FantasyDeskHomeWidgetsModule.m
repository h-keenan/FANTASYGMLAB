#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(FantasyDeskHomeWidgets, NSObject)
RCT_EXTERN_METHOD(write:(NSString *)json resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(clear:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
@end
