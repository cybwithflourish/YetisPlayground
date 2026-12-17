// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  TOKEN_COOKIE,
  allowedProxyPath,
  clearCookieHeader,
  cookieHeader,
  isSecureRequest,
  oauthConfig,
  readCookie,
  safeReturnTo,
  sameOrigin,
  seal,
  tokenFromRequest,
  unseal,
} from './github-session';

describe('github session helpers', () => {
  it('needs both OAuth env vars and falls back to the client secret for the cookie key', () => {
    assert.equal(oauthConfig({ GITHUB_CLIENT_ID: 'id' }), null);
    const config = oauthConfig({ GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret' });
    assert.equal(config?.secret, 'secret');
    assert.equal(oauthConfig({ GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 's', GITHUB_SESSION_SECRET: 'k' })?.secret, 'k');
  });

  it('seals and unseals, and rejects tampering or the wrong key', () => {
    const sealed = seal('gho_token', 'key');
    assert.notEqual(sealed, 'gho_token');
    assert.equal(unseal(sealed, 'key'), 'gho_token');
    assert.equal(unseal(sealed, 'other'), null);
    const flipped = sealed.slice(0, -2) + (sealed.endsWith('A') ? 'BB' : 'AA');
    assert.equal(unseal(flipped, 'key'), null);
    assert.equal(unseal('short', 'key'), null);
  });

  it('writes httpOnly SameSite=Lax cookies and reads them back', () => {
    const header = cookieHeader(TOKEN_COOKIE, 'a b', { maxAge: 60, secure: true });
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Lax/);
    assert.match(header, /Secure/);
    assert.match(clearCookieHeader(TOKEN_COOKIE, false), /Max-Age=0/);
    assert.equal(readCookie('x=1; ' + TOKEN_COOKIE + '=a%20b', TOKEN_COOKIE), 'a b');
    assert.equal(readCookie(null, TOKEN_COOKIE), null);
  });

  it('reads the token only from a valid sealed cookie', () => {
    const config = oauthConfig({ GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret' });
    const cookie = TOKEN_COOKIE + '=' + encodeURIComponent(seal('tok', 'secret'));
    assert.equal(tokenFromRequest(new Request('https://yp.test/', { headers: { cookie } }), config), 'tok');
    assert.equal(tokenFromRequest(new Request('https://yp.test/', { headers: { cookie: TOKEN_COOKIE + '=junk' } }), config), null);
    assert.equal(tokenFromRequest(new Request('https://yp.test/', { headers: { cookie } }), null), null);
  });

  it('keeps redirects on this site', () => {
    assert.equal(safeReturnTo('/p/abc?x=1'), '/p/abc?x=1');
    assert.equal(safeReturnTo('https://evil.test'), '/');
    assert.equal(safeReturnTo('//evil.test'), '/');
    assert.equal(safeReturnTo('/\\evil.test'), '/');
    assert.equal(safeReturnTo(null), '/');
  });

  it('forwards only the GitHub API paths Git sync needs', () => {
    assert.equal(allowedProxyPath('/user'), true);
    assert.equal(allowedProxyPath('/user/repos'), true);
    assert.equal(allowedProxyPath('/repos/a/b/git/trees/x'), true);
    assert.equal(allowedProxyPath('/user/emails'), false);
    assert.equal(allowedProxyPath('/orgs/a'), false);
    assert.equal(allowedProxyPath('/repos/a/b/../../user'), false);
  });

  it('accepts same-origin writes and refuses cross-site ones', () => {
    assert.equal(sameOrigin(new Request('https://yp.test/x', { method: 'POST', headers: { origin: 'https://yp.test', host: 'yp.test' } })), true);
    assert.equal(sameOrigin(new Request('https://yp.test/x', { method: 'POST', headers: { origin: 'https://evil.test', host: 'yp.test' } })), false);
    assert.equal(isSecureRequest(new Request('http://yp.test/', { headers: { 'x-forwarded-proto': 'https' } })), true);
  });
});
