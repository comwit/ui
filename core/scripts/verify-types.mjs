// Type-checks test/types/consumer.mts against the built package under `moduleResolution: "nodenext"`,
// the strictest resolver a consumer can use. Declarations are checked too (`skipLibCheck: false`), so
// a relative specifier that does not name its file fails here instead of silently typing as `any`.
// Only diagnostics from this package count; dependencies' own declarations are not ours to fix.
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const configPath = resolve(root, 'test/types/tsconfig.json')
const config = ts.parseJsonConfigFileContent(
  ts.readConfigFile(configPath, ts.sys.readFile).config,
  ts.sys,
  dirname(configPath)
)
const program = ts.createProgram(config.fileNames, config.options)
const owned = [resolve(root, 'dist') + sep, resolve(root, 'test') + sep]
const declarations = program.getSourceFiles().filter((file) => file.fileName.startsWith(owned[0]))
const diagnostics = [...config.errors, ...ts.getPreEmitDiagnostics(program)].filter(
  (diagnostic) => !diagnostic.file || owned.some((dir) => diagnostic.file.fileName.startsWith(dir))
)

if (declarations.length === 0)
  diagnostics.push({
    category: ts.DiagnosticCategory.Error,
    code: 0,
    file: undefined,
    start: undefined,
    length: undefined,
    messageText: 'No declarations from dist were loaded. Run `pnpm build` first.',
  })

if (diagnostics.length > 0) {
  console.error(
    ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => root,
      getNewLine: () => '\n',
    })
  )
  process.exit(1)
}

console.log(`Verified ${declarations.length} declaration files under moduleResolution nodenext.`)
