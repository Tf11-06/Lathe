import { ERRORS } from '../../shared/strings.js'

// Errors are thrown inside store mutations (so the mutation rolls back) and
// caught once, at the HTTP boundary, which turns them into
// { error: { code, message, hint, requestId } }.
export const appError = (code, status, message = ERRORS[code] || ERRORS.INTERNAL, hint = '') => {
  const err = new Error(message)
  err.code = code
  err.status = status
  err.hint = hint
  err.expose = true
  return err
}

export const notFound = () => appError('NOT_FOUND', 404)
export const forbidden = () => appError('FORBIDDEN_ROLE', 403)
export const invalid = (message, hint) => appError('VALIDATION', 400, message || ERRORS.VALIDATION, hint)
export const conflict = () => appError('VERSION_CONFLICT', 409)
