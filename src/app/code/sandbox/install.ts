import { setBrowserJSXEvaluator } from '@open-pencil/design-jsx'
import { Fragment } from '@open-pencil/design-jsx/jsx-runtime'

import { convertDesignJSXRoots } from './convert'
import { evaluateDesignJSX } from './evaluate'

/** Evaluate design sources in the same opaque frame used by the code panel. */
export function installEditorJSXSandbox(): void {
  setBrowserJSXEvaluator(async (source) => {
    const result = await evaluateDesignJSX(source)
    if (!result.ok) throw new Error(result.error)
    const roots = convertDesignJSXRoots(result.roots, result.lineOffset, result.collections)
    return roots.length === 1 ? roots[0] : Fragment({ children: roots })
  })
}
