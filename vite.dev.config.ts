import { mergeConfig } from 'vite';
import config from './vite.config.js';

export default mergeConfig(config, {
    plugins: [{
        name: 'tarot-csp-developpement',
        apply: 'serve',
        // Le préambule React Refresh et les feuilles injectées par Vite sont propres au serveur de développement.
        transformIndexHtml: (html: string) => html.replace(/^\s*<meta http-equiv="Content-Security-Policy"[^>]*>\n/m, '\n')
    }]
});
