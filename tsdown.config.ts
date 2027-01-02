import { defineConfig } from 'tsdown'

export default defineConfig([
  {
    entry: {
      superglue: 'lib/index.tsx',
      turbo: 'lib/navigators/turbo/index.tsx',
    },
    // Both entries share one copy of the core (one store module, one
    // NavigationContext) through common chunks.
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    publint: true,
    attw: { profile: 'node16' },
  },

  // Typia ttsc plugin + unplugin
  {
    entry: { typia: 'plugins/typia/typia.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: false,
    deps: { neverBundle: ['ttsc'] },
  },
])
