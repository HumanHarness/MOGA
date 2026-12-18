# series.sh <out> <A-tree> <B-tree> <pairs> cond...
source $HOME/code/moga-mac4k.noindex/tools/env; cd $HOME/code/moga-mac4k.noindex
out=$1;a=$2;b=$3;n=$4;shift 4
for i in $(seq 1 $n);do for c in "$@";do
 if [ $((i%2)) = 1 ];then l="$a $b";else l="$b $a";fi
 for t in $l;do python3 tools/run.py $out r$i $t $c || echo "FAILED r$i $t $c";done
done;done
