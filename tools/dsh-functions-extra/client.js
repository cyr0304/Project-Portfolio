/**
 * dsh-functions-extra —— 客户端半边：只放一条「刷新界面」。
 *
 * 为什么这条必须在浏览器里：刷新动作是 location.reload()，宿主进程里没有这个概念。
 * 写法按 dsh-functions 的 README「客户端半边」：window.__ModuleLoader__.load({ id, factory })，
 * 模块里 inject: ['functions']，apply 里 ctx.functions.register({...})。
 * run 拿到的 job 带 confirm / toast / get / post（dsh-functions/client.js:935-952）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-functions-extra',
  factory() {
    'use strict'

    return {
      inject: ['functions'],
      apply(ctx) {
        if (!ctx.functions || typeof ctx.functions.register !== 'function') {
          console.warn('[functions-extra] 没有 functions 服务，跳过「刷新界面」')
          return
        }

        const dispose = ctx.functions.register({
          id: 'functions.reload.page',
          title: '刷新界面',
          description: '重新加载当前页面（和 Ctrl+Shift+R 一样）\n由本插件的客户端半边提供',
          group: '系统',
          order: 10,
          keywords: ['刷新', 'reload', 'refresh'],
          async run(job) {
            const accepted = await job.confirm({
              title: '刷新界面',
              message: '重新加载当前页面？',
              detail: '未发送的输入、正在流式输出的内容会丢；会话本身不受影响。',
              confirmText: '刷新',
              cancelText: '取消',
              danger: true,
            })
            if (!accepted) return
            job.close()
            job.toast('正在刷新页面…', 'info')
            window.setTimeout(() => window.location.reload(), 0)
          },
        })

        ctx.effect(() => () => {
          try {
            dispose()
          } catch (error) {
            /* 注销失败不该让页面抛 */
          }
        })
      },
    }
  },
})
