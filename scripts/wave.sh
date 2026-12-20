#!/bin/sh
set -eu
convert -size 1280x440 gradient:'#102f50-#78b2ac' -fill '#163b59' -draw 'path "M 0,310 Q 350,100 750,300 T 1350,190 L 1350,460 L 0,460 Z"' -quality 80 public/nexus-wave.jpg
