#!/bin/bash
# Builds the dmg files (Apple Silicon and Intel) on a Mac: tools/macbuild.js sends this file over ssh. By hand on the Mac:
#   bash tools/build-mac.sh https://github.com/powervac/Alternate-Total-Commander.git main alternate-commander-build
# The folder (in the home folder) belongs to this script: everything in it that is not in the repository is deleted at every run.
set -eu

ffmpeg_for() { # the ffmpeg in the package has to be the one of the processor the package is for
  rm -f node_modules/ffmpeg-static/ffmpeg
  (cd node_modules/ffmpeg-static && npm_config_arch="$1" npm_config_platform=darwin node install.js)
  [ "$(lipo -archs node_modules/ffmpeg-static/ffmpeg)" = "$2" ] || { echo "ffmpeg is not for $2"; exit 1; }
}

main() {
  repo="$1"; commit="$2"; dir="$HOME/$3"; keys="$HOME/.$3-keys.json"
  trap 'rm -f "$keys"' EXIT # the app keys do not stay on the Mac, also when something fails
  export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" # (ssh does not read the settings of the Terminal)
  if ! command -v node >/dev/null && [ -s "$HOME/.nvm/nvm.sh" ]; then set +eu; . "$HOME/.nvm/nvm.sh"; set -eu; fi
  for x in git node npm npx clang lipo; do command -v "$x" >/dev/null || { echo "$x is missing on the Mac"; exit 1; }; done
  [ "$(node -p 'parseInt(process.versions.node)')" -ge 20 ] || { echo "Node.js 20 or newer is needed, there is $(node -v)"; exit 1; }

  if [ -e "$dir" ]; then
    [ "$(git -C "$dir" config remote.origin.url 2>/dev/null)" = "$repo" ] && [ "$(cd "$dir" && git rev-parse --show-prefix)" = "" ] && [ -e "$dir/.git/alternate-commander-build" ] || { echo "$dir exists and was not made by this script"; exit 1; }
  else
    rm -rf "$dir.new" # a download that was broken off
    git clone --quiet "$repo" "$dir.new"
    touch "$dir.new/.git/alternate-commander-build"
    mv "$dir.new" "$dir"
  fi
  cd "$dir"
  git fetch --quiet --tags origin
  git checkout --quiet --force --detach "$(git rev-parse --verify --quiet "origin/$commit" || echo "$commit")"
  git clean -ffdxq
  trap 'rm -f "$keys" "$dir/src/main/oauth-defaults.json"' EXIT
  if [ -f "$keys" ]; then mv "$keys" src/main/oauth-defaults.json; else echo "no app keys: Google and Dropbox will ask for them"; fi

  npm ci
  export CSC_IDENTITY_AUTO_DISCOVERY=false
  ffmpeg_for arm64 arm64
  npx electron-builder --mac dmg --arm64 --publish never
  ffmpeg_for x64 x86_64
  npx electron-builder --mac dmg --x64 --publish never
  ls -l dist/*.dmg
}

main "$@" </dev/null # everything above is read before anything runs: npm must not eat the rest of the script
