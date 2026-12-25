# Showcase teaser

The Tobs teaser (`examples/tobs`) remade the way a promo is actually cut: live footage under every scene, a scrim,
glows and film grain, viewfinder marks, a camera that pushes in, a prompt that types itself and a pointer that presses
the button. The Studio's demo project (`scripts/studio-seed.ts`) starts from the plain teaser and has the agent apply
this one, so history and the change review show a real before and after.

- `compositions/`: the film, `teaser.tsx` and the files its groups are in (same scenes and layer names as the plain teaser).
- `textures/`: grain, vignette and glow images, made for MOGA (ours).
- `media.json`: the footage. It is not in the repository: Mixkit's free licence lets a video use the clips but not
  pass the files on, so `node scripts/showcase.ts <project>` fetches and cuts them into the project's `media/`
  (cached in `~/.moga/cache/showcase`).
- `en.json`: English for the lines the plain teaser does not have.

| File        | Mixkit clip                                         |
| ----------- | --------------------------------------------------- |
| neon.mp4    | 4447 Neon signs with Japanese letters               |
| code.mp4    | 1729 Software developer typing code, macro close up |
| servers.mp4 | 23282 Bluish data center hallway                    |
| office.mp4  | 39839 Man working on computer in an office at night |
| street.mp4  | 4231 Pedestrian walk in Tokyo                       |
| sparks.mp4  | 18151 Sparkles of neon lights flying in the dark    |
