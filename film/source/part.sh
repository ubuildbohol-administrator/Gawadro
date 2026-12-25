# part.sh name W H samples from to    renders the film in two halves at once and joins them
n=$1; m=$((($5+$6)/2)); node drive.mjs render $5 $m $4 ${n}_a.mp4 $2 $3 & node drive.mjs render $m $6 $4 ${n}_b.mp4 $2 $3 & wait
printf "file '%s_a.mp4'\nfile '%s_b.mp4'\n" $n $n > $n.txt; ffmpeg -v error -y -f concat -safe 0 -i $n.txt -i mix.wav -c:v copy -c:a aac -b:a 320k -movflags +faststart $n.mp4 && echo joined && ffprobe -v error -show_entries format=duration,size -of csv $n.mp4
