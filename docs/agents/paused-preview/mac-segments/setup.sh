set -euo pipefail
# usage: setup.sh <tree> ...  : deps and build caches, each tree its own
ROOT=$HOME/code/moga-mac4k.noindex; OLD=$HOME/moga-visible-727f9b463-RFjvHx
source $ROOT/tools/env
test -d $ROOT/node_modules || cp -cR /private/tmp/mogamem.MjmSRI/m/node_modules $ROOT/node_modules
for t in "$@"; do
 x=${t%%[0-9d]*}
 ln -sfn $ROOT/node_modules $ROOT/x/$t/node_modules
 cp -cR $OLD/$x/m/studio/.nsh $ROOT/x/$t/studio/
 cp -cR $OLD/$x/m/engine/target $ROOT/x/$t/engine/
 mkdir -p $ROOT/x/$t/engine/format; test -e $ROOT/x/$t/engine/format/dist || cp -cR $OLD/$x/m/engine/format/dist $ROOT/x/$t/engine/format/
 cp $OLD/entry.tsx $ROOT/x/$t/studio/test/mem-entry.tsx
 echo "import {open,test} from 'nsh/test';test('warm',async()=>{})" > $ROOT/x/$t/studio/test/mem.test.tsx
 find $ROOT/x/$t/studio/.nsh/rust -name Cargo.toml -exec sed -i '' "s@$OLD/$x/m@$ROOT/x/$t@g" {} +
 dir=$(cd $ROOT/x/$t/studio/.nsh/rust; cargo metadata --format-version 1 --no-deps|python3 -c 'import sys,json;print(json.load(sys.stdin)["build_directory"])')
 echo "$t $dir"; echo "$dir" > $ROOT/formal/$t.cache
 test -e "$dir" || cp -cR "$(cat $OLD/$x/cache)" "$dir"
done
