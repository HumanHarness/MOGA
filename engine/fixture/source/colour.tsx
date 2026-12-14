// Pictures in Display P3 (a phone's photo, as a PNG and a JPEG with the Display P3 profile embedded) drawn in their
// own colours: the engine reads the profile (colour::Source::from_icc) natively and, on the web, from the file the page
// decoded unconverted. engine/fixture/colour/p3-lcms.png is the same two converted to sRGB by Little CMS (Pillow's
// ImageCms, relative colorimetric), the reference both are held to. Made with:
//   hue sweep, full saturation fading to half value over the top 64 rows, softer colours below (Python colorsys),
//   saved by Pillow with icc_profile=DisplayP3.icc (engine/fixture/icc), the JPEG at quality 95 without subsampling
export default (
  <Composition id="colour" width={512} height={128} fps={30} duration={1} background="#000000">
    <Image id="png" src="media/p3.png" x={128} y={64} w={256} h={128} />
    <Image id="jpg" src="media/p3.jpg" x={384} y={64} w={256} h={128} />
  </Composition>
);
