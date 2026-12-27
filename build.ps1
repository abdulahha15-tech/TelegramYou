$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = $PSScriptRoot

function New-IcoFromPng([string]$png, [string]$icoOut, [int[]]$sizes) {
  $src = [System.Drawing.Bitmap]::FromFile($png)
  $streams = @()
  foreach ($s in $sizes) {
    $b = New-Object System.Drawing.Bitmap($s, $s)
    $g = [System.Drawing.Graphics]::FromImage($b)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.DrawImage($src, 0, 0, $s, $s)
    $g.Dispose()
    $ms = New-Object System.IO.MemoryStream
    $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $streams += ,@($s, $ms.ToArray())
    $b.Dispose()
  }
  $src.Dispose()
  $out = New-Object System.IO.MemoryStream
  $bw = New-Object System.IO.BinaryWriter($out)
  $bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$streams.Count)
  $offset = 6 + 16 * $streams.Count
  foreach ($entry in $streams) {
    $s = $entry[0]; $data = $entry[1]
    if ($s -ge 256) { $dim = 0 } else { $dim = $s }
    $bw.Write([Byte]$dim); $bw.Write([Byte]$dim); $bw.Write([Byte]0); $bw.Write([Byte]0)
    $bw.Write([UInt16]1); $bw.Write([UInt16]32)
    $bw.Write([UInt32]$data.Length); $bw.Write([UInt32]$offset)
    $offset += $data.Length
  }
  foreach ($entry in $streams) { $bw.Write($entry[1]) }
  $bw.Flush()
  [System.IO.File]::WriteAllBytes($icoOut, $out.ToArray())
  $bw.Close()
  Write-Host "ICO: $icoOut ($((Get-Item $icoOut).Length) bytes)"
}

Write-Host '[1/5] Icon...'
$ico = Join-Path $root 'assets\icon.ico'
New-IcoFromPng (Join-Path $root 'assets\icon.png') $ico @(16, 24, 32, 48, 64, 128, 256)

Write-Host '[2/5] Stage www...'
$dist = Join-Path $root 'dist'
if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory -Path (Join-Path $dist 'www\assets') -Force | Out-Null
Copy-Item (Join-Path $root 'index.html') (Join-Path $dist 'www') -Force
Copy-Item (Join-Path $root 'index.css') (Join-Path $dist 'www') -Force
Copy-Item (Join-Path $root 'app.js') (Join-Path $dist 'www') -Force
foreach ($pwaFile in @('manifest.webmanifest', 'sw.js')) {
  if (Test-Path (Join-Path $root $pwaFile)) { Copy-Item (Join-Path $root $pwaFile) (Join-Path $dist 'www') -Force }
}
Get-ChildItem (Join-Path $root 'assets') -File | ForEach-Object { Copy-Item $_.FullName -Destination (Join-Path $dist 'www\assets') -Force }
$fontsSrc = Join-Path $root 'assets\fonts'
if (Test-Path $fontsSrc) {
  New-Item -ItemType Directory -Path (Join-Path $dist 'www\assets\fonts') -Force | Out-Null
  Get-ChildItem $fontsSrc -File | ForEach-Object { Copy-Item $_.FullName -Destination (Join-Path $dist 'www\assets\fonts') -Force }
}
$vendorSrc = Join-Path $root 'assets\vendor'
if (Test-Path $vendorSrc) {
  New-Item -ItemType Directory -Path (Join-Path $dist 'www\assets\vendor') -Force | Out-Null
  Get-ChildItem $vendorSrc -File | ForEach-Object { Copy-Item $_.FullName -Destination (Join-Path $dist 'www\assets\vendor') -Force }
}

Write-Host '[3/5] Bundle www -> embedded www.zip...'
$bundle = Join-Path $dist 'www_bundle.zip'
if (Test-Path $bundle) { Remove-Item $bundle -Force }
Compress-Archive -Path (Join-Path $dist 'www\*') -DestinationPath $bundle -CompressionLevel Optimal

Write-Host '[4/5] Compile TelegramYou.exe (self-contained launcher)...'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$outExe = Join-Path $dist 'TelegramYou.exe'
$src = Join-Path $root 'src\Program.cs'
$cscArgs = @('/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', ('/win32icon:' + $ico), ('/out:' + $outExe), ('/resource:' + $bundle + ',TelegramYou.www.zip'), $src, '/r:System.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Core.dll', '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll')
& $csc @cscArgs
if ($LASTEXITCODE -ne 0) { throw "csc failed: $LASTEXITCODE" }
Remove-Item $bundle -Force
Write-Host ("TelegramYou.exe: {0} KB" -f [math]::Round((Get-Item $outExe).Length / 1KB))

$readme = @"
Telegram You 2.13 - tvoj messendzher v stile Material 3 Expressive
================================================================
Zapusk: TelegramYou.exe (otkroet okno prilozheniya-bez-ramok cherez Microsoft Edge).
Trebuet Windows 10/11 i ustanovlennyj Microsoft Edge (est v sisteme po umolchaniyu).
Rabotaet tolko cherez internet (soobshcheniya, poisk po nomeru, pogoda).
Interfejs vstroen v exe: exe mozhno skopirovat na rabochij stol i zapuskat cherez yarlyk.
Dannye (chaty, nastroyki) hranyatsya v %LOCALAPPDATA%\TelegramYou.
Udalenie: udalite yarlyk, papku %LOCALAPPDATA%\TelegramYou i papku programmy.
"@
Set-Content (Join-Path $dist 'README.txt') $readme -Encoding UTF8

Write-Host '[5/5] Files:'
Get-ChildItem $dist -Recurse -File | ForEach-Object { "{0,-28} {1,8}" -f $_.FullName.Substring($dist.Length + 1), $_.Length }
