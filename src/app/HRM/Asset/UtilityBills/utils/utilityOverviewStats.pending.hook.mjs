const stubUrl = 'data:text/javascript,export%20const%20UTILITY_TOGGLE_FIELDS%20%3D%20%5B%5D%3B';

export async function resolve(specifier, context, nextResolve) {
    if (String(specifier).includes('AddUtilityModal')) {
        return { shortCircuit: true, url: stubUrl };
    }
    if (specifier.startsWith('.') && !/\.[a-z0-9]+$/i.test(specifier)) {
        return nextResolve(`${specifier}.js`, context);
    }
    return nextResolve(specifier, context);
}
