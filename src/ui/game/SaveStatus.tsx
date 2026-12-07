export type SaveStatusKind = 'failed' | 'conflict';

export function SaveStatus({ kind }: { kind: SaveStatusKind }) {
    return <p className="save-status" role="status">{kind === 'conflict'
        ? 'Partie mise à jour depuis un autre onglet.'
        : 'Sauvegarde impossible : la partie continue sans reprise garantie'}</p>;
}
