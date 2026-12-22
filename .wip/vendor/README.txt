npm i three@0.188 esbuild   (in a scratch folder outside the repository, with entry.js copied beside node_modules)
npx esbuild entry.js --bundle --format=esm --minify --legal-comments=eof --target=es2022 --outfile=<repo>/static/station/vendor/three.js
