/**
 * dsh-reload-shortcut — browser half.
 *
 * Registers one editable shortcut command, 「刷新页面」, whose action reloads the
 * running client page (the effect the dev-only Ctrl+R menu item has). The
 * release build drops that menu item, so without this command there is nothing
 * to bind. Desktop defaults use Ctrl+Shift+R / Cmd+Shift+R: plain Ctrl+R is
 * already claimed by the built-in page.refresh default, and register() rejects
 * overlapping defaults. Web stays unbound because browsers own that combination.
 */
window.__ModuleLoader__.load({
  id: 'dsh-reload-shortcut',
  factory: () => {
    const DEFAULTS = {
      'desktop:windows': { code: 'KeyR', modifiers: ['primary', 'shift'] },
      'desktop:linux': { code: 'KeyR', modifiers: ['primary', 'shift'] },
      'desktop:macos': { code: 'KeyR', modifiers: ['primary', 'shift'] },
    }

    return {
      inject: ['shortcuts'],
      apply(ctx) {
        ctx.effect(() => ctx.shortcuts.register({
          id: 'app.reloadPage',
          label: () => '刷新页面',
          aliases: ['reload', 'refresh', 'reload page', '刷新'],
          defaults: DEFAULTS,
          regions: ['page', 'editable'],
          modals: [],
          resolve: () => ({
            status: 'handled',
            run: () => {
              // Defer one frame so the shortcut dispatcher can finish its own
              // bookkeeping before the document goes away.
              window.setTimeout(() => window.location.reload(), 0)
            },
          }),
        }), 'dsh-reload-shortcut: reload page command')
      },
    }
  },
})
