// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { looksLikeSignIn } from '../src/renderer/src/lib/aiTools'

describe('website reading: sign-in pages', () => {
  it('a page with a password box, or a short "Sign in" page, is a sign-in page', () => {
    expect(looksLikeSignIn('<html><body><form><input type="email"><input type="password"></form></body></html>')).toBe(true)
    expect(looksLikeSignIn('<html><head><title>Log in | Learn</title></head><body><p>Welcome back</p></body></html>')).toBe(true)
  })
  it('an ordinary page that mentions signing in is not', () => {
    const long = '<p>' + 'How to sign in to the service and what to do next. '.repeat(80) + '</p>'
    expect(looksLikeSignIn(`<html><head><title>Getting started</title></head><body>${long}</body></html>`)).toBe(false)
    expect(looksLikeSignIn('<html><head><title>Docs</title></head><body><h1>Install</h1></body></html>')).toBe(false)
  })
})
