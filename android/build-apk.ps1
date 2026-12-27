$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem

$and = $PSScriptRoot
$root = Split-Path -Parent $and
$sdk = 'C:\AndroidSdk'
$bt = Join-Path $sdk 'build-tools\34.0.0'
$androidJar = Join-Path $sdk 'platforms\android-34\android.jar'

$jdk = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path (Join-Path $_.FullName 'bin\javac.exe') } | Sort-Object Name -Descending | Select-Object -First 1
if ($jdk) { $jdkDir = $jdk.FullName; $env:JAVA_HOME = $jdkDir; $env:PATH = (Join-Path $jdkDir 'bin') + ';' + $env:PATH }
else { $jdkDir = Split-Path -Parent (Split-Path -Parent (Get-Command java.exe).Source) }
$javac = Join-Path $jdkDir 'bin\javac.exe'
$keytool = Join-Path $jdkDir 'bin\keytool.exe'

$work = Join-Path $and 'build'
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Path $work -Force | Out-Null

Write-Host '[1/7] Сборка web-части в assets\www...'
$assetsWww = Join-Path $and 'assets\www'
if (Test-Path $assetsWww) { Remove-Item $assetsWww -Recurse -Force }
New-Item -ItemType Directory -Path $assetsWww -Force | Out-Null
foreach ($f in @('index.html', 'index.css', 'app.js', 'manifest.webmanifest')) { if (Test-Path (Join-Path $root $f)) { Copy-Item (Join-Path $root $f) (Join-Path $assetsWww $f) -Force } }
Copy-Item (Join-Path $root 'assets') (Join-Path $assetsWww 'assets') -Recurse -Force
# Иконки/лого сайта не нужны в ассетах android
Get-ChildItem $assetsWww -Recurse -Filter 'icon.ico' | Remove-Item -Force

Write-Host '[2/7] Иконки mipmap...'
$srcIcon = [System.Drawing.Bitmap]::FromFile((Join-Path $root 'assets\icon.png'))
$dens = @{ 'mdpi' = 48; 'hdpi' = 72; 'xhdpi' = 96; 'xxhdpi' = 144; 'xxxhdpi' = 192 }
foreach ($k in $dens.Keys) {
  $size = $dens[$k]
  $dir = Join-Path $and "res\mipmap-$k"
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
  $b = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::FromArgb(255, 19, 10, 29))
  $g.DrawImage($srcIcon, 0, 0, $size, $size)
  $g.Dispose()
  $b.Save((Join-Path $dir 'ic_launcher.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  $b.Dispose()
}
$srcIcon.Dispose()

Write-Host '[3/7] aapt2 compile/link ресурсов...'
$aapt2 = Join-Path $bt 'aapt2.exe'
& $aapt2 compile --dir (Join-Path $and 'res') -o (Join-Path $work 'res.zip')
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed: $LASTEXITCODE" }
$unsigned = Join-Path $work 'unsigned.apk'
& $aapt2 link -o $unsigned -I $androidJar --manifest (Join-Path $and 'AndroidManifest.xml') (Join-Path $work 'res.zip') --java (Join-Path $work 'gen')
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed: $LASTEXITCODE" }

Write-Host '[4/7] Компиляция Java...'
$classesDir = Join-Path $work 'classes'
New-Item -ItemType Directory -Path $classesDir -Force | Out-Null
$javaList = New-Object System.Collections.Generic.List[string]
Get-ChildItem (Join-Path $and 'src') -Recurse -Filter '*.java' | ForEach-Object { $javaList.Add($_.FullName) }
$genDir = Join-Path $work 'gen'
if (Test-Path $genDir) { Get-ChildItem $genDir -Recurse -Filter '*.java' | ForEach-Object { $javaList.Add($_.FullName) } }
$javaFiles = $javaList.ToArray()
$prevEapJ = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
& $javac --release 8 -parameters -nowarn -encoding UTF-8 -classpath $androidJar -d $classesDir $javaFiles 2>&1 | Out-String | Write-Host
$javacExit = $LASTEXITCODE
$ErrorActionPreference = $prevEapJ
if ($javacExit -ne 0) { throw "javac failed: $javacExit" }

Write-Host '[5/7] DEX (d8)...'
$dexDir = Join-Path $work 'dex'
New-Item -ItemType Directory -Path $dexDir -Force | Out-Null
$classFiles = Get-ChildItem $classesDir -Recurse -Filter '*.class' | ForEach-Object { $_.FullName }
$env:JAVA_HOME = $jdkDir
$d8 = Join-Path $bt 'd8.bat'
$prevEap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
$d8out = & $d8 --lib $androidJar --min-api 24 --output $dexDir $classFiles 2>&1 | Out-String
$ErrorActionPreference = $prevEap
Write-Host $d8out
if (-not (Test-Path (Join-Path $dexDir 'classes.dex'))) { throw 'd8 did not produce classes.dex' }

Write-Host '[6/7] Упаковка assets, classes.dex, zipalign...'
$zip = [System.IO.Compression.ZipFile]::Open($unsigned, 'Update')
try {
  # assets добавляем вручную с прямыми слешами: aapt2 -A на Windows пишет пути с обратными слешами,
  # из-за чего WebView не находит file:///android_asset/www/index.html («Не удалось открыть страницу»).
  $assetsRoot = Join-Path $and 'assets'
  $baseLen = $assetsRoot.Length + 1
  Get-ChildItem $assetsRoot -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($baseLen).Replace('\', '/')
    $name = 'assets/' + $rel
    $old = $zip.GetEntry($name)
    if ($old) { $old.Delete() }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $name, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
  $entry = $zip.GetEntry('classes.dex')
  if ($entry) { $entry.Delete() }
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $dexDir 'classes.dex'), 'classes.dex', [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
} finally { $zip.Dispose() }
$aligned = Join-Path $work 'aligned.apk'
& (Join-Path $bt 'zipalign.exe') -f -p 4 $unsigned $aligned
if ($LASTEXITCODE -ne 0) { throw "zipalign failed: $LASTEXITCODE" }

Write-Host '[7/7] Подпись APK...'
$ksDir = Join-Path $and 'keystore'
New-Item -ItemType Directory -Path $ksDir -Force | Out-Null
$ks = Join-Path $ksDir 'telegramyou.keystore'
if (-not (Test-Path $ks)) {
  $prevEapK = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  & $keytool -genkeypair -v -keystore $ks -alias telegramyou -keyalg RSA -keysize 2048 -validity 10000 -storepass telegramyou123 -keypass telegramyou123 -dname 'CN=Telegram You, O=Telegram You, C=RU' 2>&1 | Out-String | Write-Host
  $ktExit = $LASTEXITCODE
  $ErrorActionPreference = $prevEapK
  if ($ktExit -ne 0) { throw "keytool failed: $ktExit" }
}
$outApk = Join-Path $root 'TelegramYou-android.apk'
if (Test-Path $outApk) { Remove-Item $outApk -Force }
$prevEap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
$apksigner = Join-Path $bt 'apksigner.bat'
$asOut = & $apksigner sign --ks $ks --ks-pass 'pass:telegramyou123' --key-pass 'pass:telegramyou123' --v1-signing-enabled true --v2-signing-enabled true --out $outApk $aligned 2>&1 | Out-String
$ErrorActionPreference = $prevEap
Write-Host $asOut
if (-not (Test-Path $outApk)) { throw 'APK was not created' }
$verify = & $apksigner verify --print-certs $outApk 2>&1 | Out-String
Write-Host $verify
Write-Host ("APK: {0} ({1} bytes)" -f $outApk, (Get-Item $outApk).Length)
Copy-Item $outApk (Join-Path (Split-Path -Parent $root) 'TelegramYou-android.apk') -Force
Write-Host 'Готово.'
