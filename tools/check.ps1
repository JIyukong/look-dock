$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
node --test tests/*.test.js
if ($LASTEXITCODE) {throw 'Node tests failed'}
node -e "require('./cloudfunctions/stallShowroom')"
if ($LASTEXITCODE) {throw 'Cloud function import failed'}
$tools = Join-Path ${env:ProgramFiles(x86)} 'Tencent/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec'
Push-Location miniprogram
try {
    & (Join-Path $tools 'wcc.exe') -d ./pages/showroom/index.wxml | Out-Null
    if ($LASTEXITCODE) {throw 'WXML compilation failed'}
    & (Join-Path $tools 'wcsc.exe') ./pages/showroom/index.wxss | Out-Null
    if ($LASTEXITCODE) {throw 'WXSS compilation failed'}
    & (Join-Path $tools 'wcc.exe') -d ./pages/staff/index.wxml | Out-Null
    if ($LASTEXITCODE) {throw 'Staff WXML compilation failed'}
    & (Join-Path $tools 'wcsc.exe') ./pages/staff/index.wxss | Out-Null
    if ($LASTEXITCODE) {throw 'Staff WXSS compilation failed'}
    Write-Output 'WXML + WXSS OK'
} finally { Pop-Location }

