// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('interdit toute destination de formulaire dans la CSP', () => {
    const html = readFileSync('index.html', 'utf8');
    const page = new DOMParser().parseFromString(html, 'text/html');
    const policy = page.head.querySelector<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy" i]');
    expect(policy).not.toBeNull();
    const directives = policy!.content.split(';').map(directive => directive.trim().split(/\s+/));
    const formAction = directives.find(([name]) => name?.toLowerCase() === 'form-action');
    expect(formAction?.slice(1)).toEqual(["'none'"]);
});
