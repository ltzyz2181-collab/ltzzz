import sys, subprocess, os
import imageio_ffmpeg

ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
d = r"C:\Users\李天柱\Desktop\LTZZZ-WorkBuddy\knowledge\results\ops-batch-20261219\videos"
a = os.path.join(d, "Vertical_9_16_minimal_tech_pro_2026-12-19T05-43-57.mp4")
b = os.path.join(d, "Vertical_9_16_minimal_tech_pro_2026-12-19T05-49-06.mp4")
lst = os.path.join(d, "concat_list.txt")
out = os.path.join(d, "LTZZZ-agent-economy-vertical-30s-20261219.mp4")

with open(lst, "w", encoding="utf-8") as f:
    f.write("file '" + a.replace("\\", "/") + "'\n")
    f.write("file '" + b.replace("\\", "/") + "'\n")

cmd = [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", lst,
       "-c", "copy", out]
print("RUN:", " ".join(cmd))
r = subprocess.run(cmd, capture_output=True, text=True)
print("EXIT:", r.returncode)
print("STDERR_TAIL:", r.stderr[-1500:])
if os.path.exists(out):
    print("OUT:", out, os.path.getsize(out), "bytes")
