#!/usr/bin/env bash
# The appimagetool `nsh package --format appimage` runs for the Linux app (NSH_APPIMAGETOOL, scripts/studio-release.ts),
# called as it is: [options] <AppDir> <AppImage>. It puts GTK 4 in the AppDir, then packs it with appimagetool and the
# runtime both pinned (by itself the tool fetches the newest runtime each time).
#
# GTK 4 comes with GNOME and with Ubuntu, not with every desktop. The app looks for its libraries in the system's folders
# first and in the ones carried here last: the system's own are newer, with the person's input methods and graphics
# drivers built against them. The order is in the app's file (DT_RPATH, which its libraries' libraries follow too) and not
# in LD_LIBRARY_PATH, which every program the app starts would inherit.
set -euo pipefail

[[ "$(uname -m)" == x86_64 ]] || { echo "linux-appimagetool.sh: only x86_64 is pinned" >&2; exit 1; }
cache=${XDG_CACHE_HOME:-$HOME/.cache}/moga-appimage
mkdir -p "$cache"
fetch() { # name url sha256
  local file=$cache/$1-${3:0:12}
  if [[ ! -e "$file" ]]; then
    curl -fsSL --retry 3 -o "$file.part" "$2"
    echo "$3  $file.part" | sha256sum -c --quiet - >&2
    chmod +x "$file.part"
    mv "$file.part" "$file"
  fi
  echo "$file"
}
tool=$(fetch appimagetool https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0)
runtime=$(fetch runtime https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64 2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d)

appdir=${*: -2:1}
if [[ $# -ge 2 && -d "$appdir/usr/lib" ]]; then
  app=$(sed -n 's/^exec "$HERE\/\(.*\)" "$@"$/\1/p' "$appdir/AppRun")
  [[ -x "$appdir/$app" ]] || { echo "linux-appimagetool.sh: AppRun is not as nsh writes it" >&2; exit 1; }
  gtk=$appdir/usr/lib/gtk
  rm -rf "$gtk"
  mkdir -p "$gtk/licenses" "$gtk/share/glib-2.0/schemas"
  # what every desktop has, and what must match the system's drivers, is left to it
  # (https://github.com/AppImage/pkg2appimage/blob/master/excludelist)
  theirs='^(ld-linux.*|lib(c|m|dl|rt|pthread|stdc\+\+|gcc_s|X11|X11-xcb|xcb|asound|fontconfig|freetype|harfbuzz|expat|z|fribidi|vulkan|wayland-client)\.so.*)$'
  ldd "$appdir/$app" | awk '$3 ~ /^\// {print $3}' | while read -r lib; do
    [[ "$(basename "$lib")" =~ $theirs ]] && continue
    cp -L "$lib" "$gtk/"
    # by name: dpkg may know a library under /lib that the loader finds under /usr/lib
    package=$(dpkg-query -S "*/$(basename "$(realpath "$lib")")" | head -1 | cut -d: -f1)
    cp -L "/usr/share/doc/$package/copyright" "$gtk/licenses/$package"
  done
  [[ -e "$gtk/libgtk-4.so.1" ]] || { echo "linux-appimagetool.sh: no GTK 4 to carry" >&2; exit 1; }
  # GTK stops the app when a dialog's settings have no schema
  cp /usr/share/glib-2.0/schemas/org.gtk.gtk4.*.xml "$gtk/share/glib-2.0/schemas/"
  glib-compile-schemas "$gtk/share/glib-2.0/schemas"
  patchelf --force-rpath --set-rpath "/usr/lib/x86_64-linux-gnu:/lib/x86_64-linux-gnu:/usr/lib64:/lib64:/usr/lib:/lib:\$ORIGIN/$(realpath --relative-to="$(dirname "$appdir/$app")" "$gtk")" "$appdir/$app"
  cat >"$appdir/AppRun" <<RUN
#!/bin/sh
HERE="\$(dirname "\$(readlink -f "\$0")")"
export XDG_DATA_DIRS="\${XDG_DATA_DIRS:-/usr/local/share:/usr/share}:\$HERE/usr/lib/gtk/share"
exec "\$HERE/$app" "\$@"
RUN
fi
exec "$tool" --runtime-file "$runtime" "$@"
