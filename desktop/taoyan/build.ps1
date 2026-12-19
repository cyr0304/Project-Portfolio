param([string]$OutputPath = (Join-Path $PSScriptRoot '桃焰.exe'), [switch]$Diagnostics)
$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$petCompiler = Join-Path $framework 'csc.exe'
$compileOptions = @(
    '/nologo', '/utf8output', '/target:winexe', '/optimize+', '/platform:anycpu',
    ('/out:"' + $OutputPath + '"'),
    ('/win32icon:"' + (Join-Path $PSScriptRoot 'pet.ico') + '"'),
    ('/resource:"' + (Join-Path $PSScriptRoot 'assets.zip') + '",PetAssets'),
    ('/reference:"' + (Join-Path $framework 'WPF\PresentationCore.dll') + '"'),
    ('/reference:"' + (Join-Path $framework 'WPF\PresentationFramework.dll') + '"'),
    ('/reference:"' + (Join-Path $framework 'WPF\WindowsBase.dll') + '"'),
    ('/reference:"' + (Join-Path $framework 'System.Xaml.dll') + '"'),
    ('/reference:"' + (Join-Path $framework 'System.IO.Compression.dll') + '"'),
    ('/reference:"' + (Join-Path $framework 'System.Runtime.Serialization.dll') + '"'),
    '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll',
    ('"' + (Join-Path $PSScriptRoot 'TaoyanPet.cs') + '"')
)
if ($Diagnostics) { $compileOptions += '/define:PET_QA' }
$petResponseFile = Join-Path $PSScriptRoot 'compile.rsp'
[IO.File]::WriteAllLines($petResponseFile, $compileOptions, (New-Object Text.UTF8Encoding($true)))
& $petCompiler ('@' + $petResponseFile)
if ($LASTEXITCODE -ne 0) { throw 'Compilation failed.' }
Get-Item -LiteralPath $OutputPath | Select-Object FullName, Length
