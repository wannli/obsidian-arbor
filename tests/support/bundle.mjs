import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
let sequence = 0;

// Each call builds a fresh module, so static fake state is isolated per suite.
// Only explicitly supplied host capabilities exist; unsupported imports fail the build.
export async function bundleTest(contents, { obsidian, configure, ...options } = {}) {
  const result = await build({
    stdin: { contents, resolveDir: root },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    ...options,
    plugins: [
      {
        name: 'test-host',
        setup(builder) {
          // esbuild does not resolve file: URLs itself. Keep explicitly shared fake
          // classes external so instanceof observes the same constructor in every import.
          builder.onResolve({ filter: /^file:/ }, ({ path }) => ({ path, external: true }));
          // Use the real installed parser through Node's loader even when the feature
          // bundle targets a browser. Inlining YAML's CJS entry into a data: ESM
          // module otherwise leaves unsupported dynamic require("process") calls.
          builder.onResolve({ filter: /^yaml$/ }, () => ({
            path: import.meta.resolve('yaml'),
            external: true,
          }));
          configure?.(builder);
          if (obsidian !== undefined) {
            builder.onResolve({ filter: /^obsidian$/ }, () => ({
              path: 'obsidian',
              namespace: 'test-host',
            }));
            builder.onLoad({ filter: /.*/, namespace: 'test-host' }, () => ({
              contents: obsidian,
              resolveDir: root,
            }));
          }
        },
      },
      ...(options.plugins ?? []),
    ],
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}#bundle-${++sequence}`
  );
}
