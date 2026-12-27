# Lightstamp

Lightstamp proves when a video was filmed. Your screen lights your face with a colour code that did not exist ten seconds earlier. The camera records the reflection, and anyone can read the time back from the finished video.

It also shows where the video was cut and which part of the picture was pasted over.

![The Lightstamp page, with a plaster head lit by the live code](docs/hero.jpg)

![The checker after someone pasted over the mouth](docs/pasted.jpg)

## Try it

You need Node 20 or newer and a recent Chrome or Edge.

```
npm install
npm run dev
```

Open http://localhost:5173. The checker loads with a sample clip, so you can press the tamper buttons straight away. To make your own clip, press **Record a clip**. Sit within arm's length of the screen, turn the brightness up and dim the room. If you have no camera, choose the 3D head.

## How it works

1. Every three seconds the [drand](https://drand.love) network publishes a random number. Many independent organisations produce it together, so no single one can predict or choose it.
2. Each number becomes 12 steps of colour for the left half of the screen and 12 for the right. There are four colours, all with the same luminance, so the screen changes hue without getting brighter or darker.
3. The camera records the light coming off your face.
4. The checker shrinks each frame to a 32 x 18 grid and follows the red/green and blue/green balance of every block. It then searches for the clock time that best explains what it sees, half a second at a time. A cut shows up as a jump in that clock.
5. It repeats the match for each block. A patch laid over the picture stops following the code while the skin around it carries on.

There is no face detection and no machine learning. The decoder is about 340 lines of plain JavaScript in [`src/decode.js`](src/decode.js).

### The seal

The light shows the earliest a clip could have been filmed. It cannot show the latest, because the numbers are public afterwards. If you choose to seal a clip, Lightstamp adds its SHA-256 fingerprint to [Sigstore's public log](https://docs.sigstore.dev/logging/overview/), which stamps it with its own time. Light and seal together put the filming inside a short window. The video never leaves your computer. Log entries are permanent.

## What we tested

Run `npm test` for the checks and `node test/bench.js` for the sweep. The sweep uses a simulated webcam with sensor noise, drifting white balance, movement and three skin tones, 20 clips per row.

| Test | Result |
|---|---|
| Untouched clip, screen light at 8% of room light or more, three skin tones | 180 of 180 right |
| Same, with the person swaying a lot | 40 of 40 right |
| Weaker light, 2% and 4%, light and brown skin | 77 of 80 right |
| Weaker light, 2% and 4%, deep skin | 18 of 40 right. At 2% nothing is readable and it says so |
| Two seconds cut out | 20 of 20 found |
| Patch pasted over part of the face | 20 of 20 found |
| Whole picture tinted with the right code | 80 of 80 caught |
| Video with no code in it | 20 of 20 refused |

The weak-light mistakes were untouched clips reported as cut. Deep skin reflects less light, so it needs a brighter screen or a darker room. The meter shows this before you record.

We also ran 150 wrong codes against each of eight video files: the sample clip, a real webcam clip, a camera test pattern and five generated patterns. None of the 1,200 was accepted. The highest score a wrong code reached was 3.2, and the correct code on the sample clip scored 147. The bar for naming a time is 15.

The first clip of a real person was filmed in a dark room at about 10 frames a second. It read correctly with a score of 100, and the cut, paste, date and tint attacks on it were all caught.

The sample clip still gave the right second after we shrank it to 640 x 360 at 15 frames a second with heavy compression, and after we mirrored it.

### What testing changed

- **It said yes to a test card.** Chrome's built-in fake camera shows a pattern that no screen has lit, and the first version announced a filming time for it. The search charged for changing its mind about the time but let the first guess in for free. The first guess now costs the same, and there is a minimum score. That case is a regression test.
- **It accused people of moving.** When a head swayed, the edges of the face looked pasted over. A tampered area must now have lit skin around it at that moment.
- **It missed ten seconds of someone else.** Footage spliced into the middle passed as one take, because the search preferred to ride over it. Any three seconds that ignore the light now break the take.
- **It could not read a mirrored selfie.** The first sample passed mirrored by luck and the second did not. The checker now tries both ways round.
- **Tinting an old video worked.** Anyone can wash old footage in today's colours. The checker now compares the face with the wall behind it, because a real screen lights the near thing much more.
- **Then a real face broke that fix.** In a dark room the wall was nearly black, so there was nothing to compare, and a tinted copy passed. The checker now also compares the two sides of the picture. Each half of a real screen lights one side more, and a tint reaches both the same.
- **A careful relight still works.** Tinting only the face gets past the light check. We left that attack in the app, and it is the reason the seal exists.

## Limits

- Bright daylight drowns the code. The meter shows how much is getting through before you record.
- A skilled forger who relights a face in real time, before the seal, could beat both checks.
- It does not check the sound, so a dubbed voice would pass. Inserts under about three seconds, very short cuts and small edits can also slip through.
- A very dark room with a wall close behind can look like a tinted video. Leave one lamp on.
- It does not say who is in the video or whether they are telling the truth.
- Skin tones, rooms and webcam colour correction have been tested in a simulator and on one real person, not yet on a range of people.
- The app trusts drand's relays over HTTPS and does not check their signatures itself.
- The screen changes about four times a second at constant luminance, which is at most two flashes a second and under the WCAG limit of three. That is not a medical guarantee. If flicker affects you, use the 3D head and hold the light still.

## Use your own clip as the sample

Record a clip, save it, then run `node tools/use-my-clip.mjs path/to/lightstamp-1234567890.mp4`. It replaces the sample on the page, so your face will be public wherever you host it.

## Credits

The idea builds on published work. [Noise-coded illumination](https://arxiv.org/abs/2507.23002) (Cornell, 2025) hides codes in room lighting. [Gerstner and Farid](https://hfarid.org/downloads/publications/cvpr22a.pdf) (2022) used screen colour to check faces on live calls. [Truth Beam](https://data.truthbeam.com/release/index.html) links projected light to the drand beacon in a lab rig. [Bennett, DiVincenzo and Linsker](https://patents.google.com/patent/US5764769A/en) described bracketing a recording in time with unpredictable challenges in 1996. Lightstamp does this with an ordinary laptop and reads the time from the pixels alone.

- Head scan: "Infinite" by Lee Perry-Smith, CC BY 3.0, from the three.js examples
- Typeface: Special Gothic, SIL Open Font License
- [three.js](https://threejs.org) (MIT) and [Vite](https://vite.dev) (MIT)
- Randomness from drand, seals from Sigstore
