$ErrorActionPreference = 'Stop'

$ROOT  = "D:\work\02\app"
$SDK   = "D:\work\02\tools\sdk"
$BT    = Join-Path $SDK "android-14"
$JAR   = Join-Path $SDK "android-34\android.jar"
$BUILD = Join-Path $ROOT "build"
$env:JAVA_HOME = "D:\work\02\tools\jdk17\jdk-17.0.13+11"
$env:Path = "$env:JAVA_HOME\bin;" + $env:Path

Write-Host "== clean =="
if (Test-Path $BUILD) { Remove-Item $BUILD -Recurse -Force }
New-Item -ItemType Directory -Path $BUILD | Out-Null
New-Item -ItemType Directory -Path (Join-Path $BUILD "gen") | Out-Null
New-Item -ItemType Directory -Path (Join-Path $BUILD "classes") | Out-Null
New-Item -ItemType Directory -Path (Join-Path $BUILD "dex") | Out-Null

Write-Host "== aapt2 compile =="
& "$BT\aapt2.exe" compile --dir "$ROOT\res" -o "$BUILD\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "== aapt2 link =="
& "$BT\aapt2.exe" link -o "$BUILD\base.apk" `
    --manifest "$ROOT\AndroidManifest.xml" `
    -I "$JAR" `
    --java "$BUILD\gen" `
    --min-sdk-version 23 --target-sdk-version 34 `
    --version-code 3 --version-name "1.2" `
    "$BUILD\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "== javac =="
$src = @()
$src += (Get-ChildItem "$ROOT\java" -Recurse -Filter *.java | ForEach-Object { $_.FullName })
$src += (Get-ChildItem "$BUILD\gen" -Recurse -Filter *.java | ForEach-Object { $_.FullName })
& javac -encoding UTF-8 -source 1.8 -target 1.8 `
    -classpath "$JAR" `
    -d "$BUILD\classes" $src
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "== d8 =="
& jar cf "$BUILD\classes.jar" -C "$BUILD\classes" .
& "$BT\d8.bat" --release --min-api 23 --lib "$JAR" --output "$BUILD\dex" "$BUILD\classes.jar"
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "== package =="
Copy-Item "$BUILD\base.apk" "$BUILD\unsigned.apk" -Force
& jar uf "$BUILD\unsigned.apk" -C "$BUILD\dex" classes.dex
if ($LASTEXITCODE -ne 0) { throw "jar update failed" }

& "$BT\zipalign.exe" -p -f 4 "$BUILD\unsigned.apk" "$BUILD\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

if (-not (Test-Path "$ROOT\keystore.jks")) {
    Write-Host "== keystore =="
    & keytool -genkeypair -keystore "$ROOT\keystore.jks" -alias duanju `
        -keyalg RSA -keysize 2048 -validity 10000 `
        -storepass duanju2026 -keypass duanju2026 `
        -dname "CN=Duanju Box, OU=Personal, O=Personal, L=CN, ST=CN, C=CN"
    if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

Write-Host "== sign =="
& "$BT\apksigner.bat" sign --ks "$ROOT\keystore.jks" `
    --ks-pass pass:duanju2026 --key-pass pass:duanju2026 `
    --out "$BUILD\app-release.apk" "$BUILD\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

& "$BT\apksigner.bat" verify --print-certs "$BUILD\app-release.apk"

$out = Get-Item "$BUILD\app-release.apk"
Write-Host ""
Write-Host ("DONE: " + $out.FullName + "  (" + [math]::Round($out.Length / 1MB, 2) + " MB)")
