// Chromium for the tests that open the web Studio. The page starts the Studio only where WebGPU has an adapter
// (web/src/boot.ts), and a machine with no GPU has one only when Chromium is allowed to draw WebGPU in software
// (SwiftShader). CHROMIUM=<path> picks the browser (one Playwright did not install).
import { chromium, type LaunchOptions } from 'playwright';

export const WEBGPU_ARGS = ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader'];

export const launchChromium = (o: LaunchOptions = {}) =>
  chromium.launch({
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    ...o,
    args: [...WEBGPU_ARGS, ...(o.args ?? [])],
  });
