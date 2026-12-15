#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
cache="$HOME/Library/Caches/PubBugRelease"
mkdir -p "$cache"
work=$(mktemp -d "$cache/build.XXXXXX")
app="$work/image/PubBug Companion.app"
bin="$app/Contents/MacOS"
resources="$app/Contents/Resources"
mkdir -p "$bin" "$resources" "$work/PubBug.iconset"
cp companion/mac/Info.plist "$app/Contents/"
cp bin/pubbug-studio.mjs "$resources/studio.mjs"
cp LICENSE "$resources/PubBug-LICENSE"
for file in LICENSE NOTICE; do
  curl -fsSL "https://raw.githubusercontent.com/openai/codex/rust-v0.177.4/$file" -o "$resources/Codex-$file"
done
for arch in arm64 x64; do
  cpu=arm64
  triple=aarch64
  nodehash=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14
  codexhash=3oTLmYi96o82dAFaxdxj0k1csY1Jw4if54aIrYUB1rE5UWNPv/mLzCQW9R4HjsVkuAOn4PUltYc41IJMDBh/9Q==
  if [[ $arch == x64 ]]; then
    cpu=x86_64
    triple=x86_64
    nodehash=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272
    codexhash=bOV0V5q7fUYrZngA2WTbhifGigA1OR4ihub5oBkiokG8uBtoeBoZm7cg4icYQPhqpcB/tuR2doKMa9xZKSFpuQ==
  fi
  node=node-v24.24.0-darwin-$arch
  [[ -f "$cache/$arch.tar.gz" ]] || curl -fsSL "https://nodejs.org/dist/v24.24.0/$node.tar.gz" -o "$cache/$arch.tar.gz"
  [[ -f "$cache/codex-$arch.tgz" ]] || curl -fsSL "https://registry.npmjs.org/@openai/codex/-/codex-0.177.4-darwin-$arch.tgz" -o "$cache/codex-$arch.tgz"
  [[ "$(shasum -a256 "$cache/$arch.tar.gz" | cut -d' ' -f1)" == "$nodehash" ]]
  [[ "$(openssl dgst -sha512 -binary "$cache/codex-$arch.tgz" | openssl base64 -A)" == "$codexhash" ]]
  tar -xOzf "$cache/$arch.tar.gz" "$node/bin/node" > "$work/node-$arch"
  tar -xOzf "$cache/$arch.tar.gz" "$node/LICENSE" > "$resources/Node-LICENSE"
  tar -xOzf "$cache/codex-$arch.tgz" "package/vendor/$triple-apple-darwin/bin/codex" > "$work/codex-$arch"
  xcrun swiftc -target "$cpu-apple-macosx14.0" companion/mac/main.swift -o "$work/PubBug-$arch"
done
for name in PubBug node codex; do
  lipo -create "$work/$name-arm64" "$work/$name-x64" -output "$bin/$name"
  chmod 755 "$bin/$name"
done
for size in 16 32 128 256 512; do
  rsvg-convert -w "$size" companion/mac/icon.svg -o "$work/PubBug.iconset/icon_${size}x$size.png"
  rsvg-convert -w "$((size*2))" companion/mac/icon.svg -o "$work/PubBug.iconset/icon_${size}x$size@2x.png"
done
iconutil -c icns "$work/PubBug.iconset" -o "$resources/PubBug.icns"
codesign --verify --strict --all-architectures "$bin/codex"
codesign --force --options runtime --timestamp --sign "$SIGN_ID" "$bin/node"
codesign --force --options runtime --timestamp --sign "$SIGN_ID" "$app"
codesign --verify --strict --deep --all-architectures "$app"
"$bin/node" --jitless --check "$resources/studio.mjs"
"$bin/codex" --version
ln -s /Applications "$work/image/Applications"
dmg="$work/PubBug-Companion.dmg"
hdiutil create -quiet -volname "PubBug Companion" -srcfolder "$work/image" -format UDZO "$dmg"
codesign --timestamp --sign "$SIGN_ID" "$dmg"
echo "$dmg"
