import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';

const ticket = /[A-Z]{2,10}-\d+/;
const privateAddress = /\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:[\w-]+\.(?:local|internal|lan|home|corp|priv|intranet))\b/i;
const infrastructure = new RegExp([
    ['local', 'host'], ['tank', '01'], ['ping', 'fr', '\\.'], ['duck', 'dns'], ['git', 'lab'], ['forge', 'jo'],
    ['gite', 'a'], ['bit', 'bucket'], ['git', 'hub']
].map(parts => parts.join('')).join('|'), 'i');

export function forbidden(line: string, path?: string): boolean {
    // Les empreintes et les références publiques des licences et dépendances sont admises.
    const normalized = line
        .replace(/^\s*"license": "(?:MPL[-]2\.0|BSD[-]3-Clause)",?$/, '')
        .replace(path === 'package-lock.json' ? /^\s*"license": "(?:BSD[-]2-Clause|CC[-]BY[-]4\.0)",?$/ : /(?!)/, '')
        .replace(/^\s*"integrity": "sha(?:256|384|512)-[A-Za-z0-9+/=]+",?$/, '')
        .replace(/https?:\/\/registry\.npmjs\.org(?=\/)/g, '')
        .replace(new RegExp('17319737\\+Davy45270@users\\.noreply\\.git' + 'hub\\.com', 'g'), '');
    if (ticket.test(normalized)) return true;
    // La CI reprend l'agent et le proxy d'images déjà publiés dans Six de chaque.
    if (path?.startsWith('.woodpecker/')) return false;
    const ipv6 = normalized.match(/[0-9a-f:.]*:[0-9a-f:.]+/gi)?.some(value => isIP(value) === 6);
    return Boolean(ipv6) || privateAddress.test(normalized) || infrastructure.test(normalized)
        || /https?:\/\/[^/\s"'<>]+/i.test(normalized.replace(/https?:\/\/(?:fftarot\.fr|creativecommons\.org)(?=\/)/g, ''));
}

const excluded = new Set(['.git', 'node_modules', 'dist', 'coverage', '.npm-cache', '.woodpecker']);

function archivePatterns(root: string) {
    const ignorePath = join(root, '.gitignore');
    if (!existsSync(ignorePath)) return [];
    return readFileSync(ignorePath, 'utf8').split(/\r?\n/).map(line => line.trimEnd())
        .filter(line => line && !line.startsWith('#')).map(line => {
            const directoryOnly = line.endsWith('/');
            const pattern = directoryOnly ? line.slice(0, -1) : line;
            const source = Array.from(pattern.replace(/^\//, ''), character => {
                if (character === '*') return '[^/]*';
                if (character === '?') return '[^/]';
                return character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            }).join('');
            return { directoryOnly, relative: pattern.includes('/'), matcher: new RegExp(`^${source}$`) };
        });
}

function archivePaths(root: string, patterns: ReturnType<typeof archivePatterns>, directory = ''): string[] {
    return readdirSync(join(root, directory), { withFileTypes: true }).flatMap(entry => {
        if (excluded.has(entry.name)) return [];
        const path = directory ? `${directory}/${entry.name}` : entry.name;
        const isDirectory = entry.isDirectory();
        if (patterns.some(({ directoryOnly, relative, matcher }) =>
            (!directoryOnly || isDirectory) && matcher.test(relative ? path : entry.name)
        )) return [];
        if (isDirectory) return archivePaths(root, patterns, path);
        return entry.isFile() ? [path] : [];
    });
}

export function scanBrand(root: string) {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    let tracked: string[] | undefined;
    try {
        tracked = git('ls-files', '-z').split('\0').filter(Boolean);
    } catch (error) {
        if (!(error instanceof Error) || !('code' in error || 'status' in error)) throw error;
    }
    const inRepository = existsSync(join(root, '.git'));
    const paths = (inRepository ? tracked : undefined) ?? archivePaths(root, archivePatterns(root));
    const hasHistory = inRepository && spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root }).status === 0;
    return {
        files: paths.flatMap(path => {
            const content = readFileSync(join(root, path));
            if (content.includes(0)) return [];
            return [
                ...(forbidden(path, path) ? [path] : []),
                ...content.toString('utf8').split('\n')
                    .flatMap((line, index) => forbidden(line, path) ? [`${path}:${index + 1}`] : [])
            ];
        }),
        commits: hasHistory ? git('log', '--format=%B').split('\n').filter(line => forbidden(line)) : []
    };
}
