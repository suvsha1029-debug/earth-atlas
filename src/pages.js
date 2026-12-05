// Relative paths also work when Pages serves the atlas under a repository name.
const assets = {
    detailTiles: true,
    images: {
        earth: './src/earth.jpg',
        clouds: './src/clouds.jpg',
        climate: './src/climate.png',
        aridity: './src/aridity.png',
    },
    classes: {},
};
let shader;

async function loadResource(path, format) {
    const response = await fetch('./src/' + path);
    if (!response.ok) throw new Error('Could not load ' + path + ' (' + response.status + ').');
    return response[format]();
}

async function startAtlas() {
    const [fragment, climate, aridity] = await Promise.all([
        loadResource('shader.glsl?v=monthly1', 'text'),
        loadResource('climate.json', 'json'),
        loadResource('aridity.json', 'json'),
    ]);
    shader = fragment;
    assets.classes = {climate, aridity};
    await boot();
}
startAtlas().catch(reportBootError);
