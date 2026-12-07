import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { cacheWatchVideo } from '../src/watch/desktop-cache.mjs';

export { cacheWatchVideo };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({
      options: {
        url: { type: 'string' },
        vault: { type: 'string' },
        'max-mb': { type: 'string', default: '190' },
        help: { type: 'boolean' },
      },
    });
    if (values.help)
      console.log(
        'npm run cache:watch -- --vault /path/to/vault --url YOUTUBE_URL [--max-mb 190]\nRequires yt-dlp, ffmpeg and ffprobe on PATH. Downloads only content you are permitted to save.',
      );
    else
      console.log(
        JSON.stringify(
          await cacheWatchVideo({
            url: values.url,
            vault: values.vault,
            maxMb: Number(values['max-mb']),
          }),
          null,
          2,
        ),
      );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
