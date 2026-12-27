#!/usr/bin/env python3
"""Assemble the single-file preview (inline CSS + model + UI) into dist/index.html."""
import os, re
D = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(D, 'src')
rd = lambda n: open(os.path.join(S, n), encoding='utf-8').read()
ui = '\n'.join(rd(n) for n in ['ui_core.js', 'ui_views1.js', 'ui_views2.js', 'ui_views3.js', 'ui_main.js'])
model = rd('model.js')
html = f'''<title>Metscco Petty Cash</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>
{rd('style.css')}
</style>
<div id="app"></div>
<div id="toast" class="toast" hidden></div>
<script>
{model}
</script>
<script>
(function () {{
'use strict';
{ui}
}})();
</script>
'''
os.makedirs(os.path.join(D, 'dist'), exist_ok=True)
open(os.path.join(D, 'dist', 'index.html'), 'w', encoding='utf-8').write(html)
print('built', len(html) // 1024, 'KB')
