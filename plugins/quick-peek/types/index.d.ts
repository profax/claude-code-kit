declare module 'claude-code' {
  interface PluginState {
    'quick-peek': {
      /** Set once this plugin loads, for the kit's image-preview to read. */
      isLoaded: boolean
    }
  }
}
