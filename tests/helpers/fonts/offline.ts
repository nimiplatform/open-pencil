import './offline-web'

/**
 * The CLI does not read the machine's installed fonts, in the tests or the CLI they run, so a
 * document draws in the same fonts on every machine. A test that needs installed fonts names
 * its own folders in `OPENPENCIL_FONT_DIRS`.
 */
process.env.OPENPENCIL_FONT_DIRS = ''
