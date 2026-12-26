// How a page is drawn on macOS: by the system's WebKit, in a window as wide as the browsers' on the
// other systems. Quick Look's is 1024 pixels wide, and cuts a wider page at its side.

/**
 * A script for `osascript -l JavaScript`: the page, the PNG to write, a folder for WebKit's compiled
 * rules, the side of the window and the side of the PNG in pixels. Fails where it draws nothing. The
 * page's scripts don't run, and nothing but files is loaded: without the rules no page is.
 */
export const WEBKIT = String.raw`
ObjC.import('WebKit')
ObjC.import('AppKit')
function run ([page, out, folder, side, pixels]) {
  const until = (test, seconds) => {
    const end = Date.now() + seconds * 1000
    while (!test() && Date.now() < end) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.02))
    return test()
  }
  // No icon in the Dock.
  $.NSApplication.sharedApplication.setActivationPolicy($.NSApplicationActivationPolicyProhibited)
  const rules = [{ trigger: { 'url-filter': '.*' }, action: { type: 'block' } }]
  for (const scheme of ['file:', 'data:', 'about:']) rules.push({ trigger: { 'url-filter': '^' + scheme }, action: { type: 'ignore-previous-rules' } })
  let offline
  $.WKContentRuleListStore.storeWithURL($.NSURL.fileURLWithPath(folder))
    .compileContentRuleListForIdentifierEncodedContentRuleListCompletionHandler('offline', JSON.stringify(rules), list => { offline = list })
  if (!until(() => offline !== undefined, 10) || offline.isNil()) throw new Error('no rules')
  const configuration = $.WKWebViewConfiguration.alloc.init
  configuration.userContentController.addContentRuleList(offline)
  configuration.websiteDataStore = $.WKWebsiteDataStore.nonPersistentDataStore
  configuration.defaultWebpagePreferences.allowsContentJavaScript = false
  const view = $.WKWebView.alloc.initWithFrameConfiguration($.NSMakeRect(0, 0, Number(side), Number(side)), configuration)
  // A page's styles and pictures may lie in folders beside its own.
  view.loadFileURLAllowingReadAccessToURL($.NSURL.fileURLWithPath(page), $.NSURL.fileURLWithPath('/'))
  until(() => view.isLoading, 1)
  until(() => !view.isLoading, 15)
  if (view.URL.isNil()) throw new Error('no page')
  const screen = $.NSScreen.mainScreen
  const shot = $.WKSnapshotConfiguration.alloc.init
  shot.snapshotWidth = Number(pixels) / (screen.isNil() ? 1 : screen.backingScaleFactor)
  let image
  view.takeSnapshotWithConfigurationCompletionHandler(shot, drawn => { image = drawn })
  if (!until(() => image !== undefined, 15) || image.isNil()) throw new Error('no picture')
  const png = $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({}))
  if (!png.writeToFileAtomically(out, true)) throw new Error('not written')
}
`
