$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$framework = Split-Path -Parent $compiler
$arguments = @(
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+',
    ('/out:' + (Join-Path $PSScriptRoot 'CodexScreenshot.exe')),
    ('/win32manifest:' + (Join-Path $PSScriptRoot '源码\app.manifest')),
    '/reference:System.dll', '/reference:System.Core.dll',
    '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll',
    ('/reference:' + (Join-Path $framework 'WPF\UIAutomationClient.dll')),
    ('/reference:' + (Join-Path $framework 'WPF\UIAutomationTypes.dll')),
    ('/reference:' + (Join-Path $framework 'WPF\WindowsBase.dll')),
    (Join-Path $PSScriptRoot '源码\CodexScreenshot.cs'),
    (Join-Path $PSScriptRoot '源码\StartupIntegration.cs')
)
& $compiler @arguments
if ($LASTEXITCODE -ne 0) { throw '编译失败；如果程序正在运行，请先退出。' }
Write-Output '编译完成：CodexScreenshot.exe'
