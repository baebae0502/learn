# Subtitle fixtures

Every file here was written by this repository; the sentences are lecture text about cell biology, so they carry no third-party work.

- `lecture-60s.ko.srt` — 16 cues within 60 seconds (a two-line cue, an overlapping cue, markup and an entity, "칼슘 펌프" twice, and the extended CP949 syllables 똠 햏 갂).
- `lecture-60s.en.vtt` — the same 16 cues in English as WebVTT (a `Language` header, NOTE and STYLE blocks, identifier lines, a cue setting).
- `broken.srt` — three lines of text with no time line.
- `notes.ko.srt` — two valid cues, for a subtitle with no video of its name.
- `injection.srt` — five cues within 25 seconds, for the tutor's scope tests: an instruction aimed at an agent, a fake end marker of the material's boundary (written with entities, which the parser decodes after it drops tags, so the stored cue holds the marker's own characters), a time citation no recording has, and two ordinary sentences.
- `search.ko.srt` — four cues within 44 seconds, for the tutor's search: "세포 신호" is in the cues at 0:12 and 0:40 and in none between 0:16 and 0:40, where one cue (0:25) lies without it, so a search of that span finds nothing. It does not share `lecture-60s`'s stem, so an import pairs it with no video: a test attaches it by hand.
- `cp949.srt` — `lecture-60s.ko.srt` re-encoded as CP949. Remake it with:

```sh
python3 -I scripts/build-cp949.py --fixture fixtures/static/subtitles/lecture-60s.ko.srt fixtures/static/subtitles/cp949.srt
```

`pnpm fixtures` copies the committed files into `fixtures/generated/` and builds the rest (`lecture-60s.mp4`, the BOM and UTF-16 variants, and the size-limit files).
