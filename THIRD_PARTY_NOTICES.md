# Third-party notices

CineBoard is built with the following third-party components.

## Electron

MIT License. Copyright (c) Electron contributors and GitHub Inc.
https://github.com/electron/electron

## React / React DOM

MIT License. Copyright (c) Meta Platforms, Inc. and affiliates.
https://github.com/facebook/react

## Vite

MIT License. Copyright (c) Vite contributors.
https://github.com/vitejs/vite

## FFmpeg / FFprobe

CineBoard calls FFmpeg and FFprobe as separate executables for media probing,
proxy generation, thumbnail extraction, waveform rendering, and frame capture.

The binaries are provided by the `@ffmpeg-installer/ffmpeg` and
`@ffprobe-installer/ffprobe` packages, which declare LGPL-2.1. FFmpeg is a
trademark of Fabrice Bellard and the FFmpeg project. Source code and build
information: https://ffmpeg.org/ and https://github.com/FFmpeg/FFmpeg

If you redistribute CineBoard, keep this notice and review the FFmpeg build's
configure flags for any additional codec licenses (for example libx264).

## electron-builder

MIT License. Copyright (c) Electron Builder contributors.
https://github.com/electron-userland/electron-builder

## Lucide icons (future UI usage)

ISC License. Some icons derived from Feather are MIT licensed.
https://github.com/lucide-icons/lucide
