import { MeshPhysicalMaterial, MeshStandardMaterial, ShaderChunk } from 'three';
import type { Material, Object3D } from 'three';

/**
 * Concrete, leaves, grass and dry tarmac have no highlight anyone could see, yet the standard material works one out
 * for every lamp and looks up a blurred reflection for every pixel. MATTE leaves that out for a whole material,
 * MATTE_ROUGH for those pixels of it that are rough, so that puddles and window panes keep their shine.
 */
const swap = (chunk: 'lights_physical_pars_fragment' | 'lights_fragment_maps', from: string, to: string) => {
  // A new version of three may word its shaders differently: better to fail in the tests than to lose the saving unnoticed.
  if (!ShaderChunk[chunk].includes(from)) throw new Error(`matte: ${chunk} has changed`);
  ShaderChunk[chunk] = ShaderChunk[chunk].replace(from, to);
};
const DIFFUSE = 'reflectedLight.directDiffuse += dotNL * .96 * directLight.color * BRDF_Lambert( material.diffuseContribution ); return;';

swap('lights_physical_pars_fragment', 'vec3 irradiance = dotNL * directLight.color;', `
	// Most lamps do not reach most pixels.
	if ( directLight.color == vec3( 0. ) ) return;
	#if defined( MATTE )
		${DIFFUSE}
	#elif defined( MATTE_ROUGH )
		if ( material.roughness > .7 ) { ${DIFFUSE} }
	#endif
	vec3 irradiance = dotNL * directLight.color;`);
swap('lights_fragment_maps', 'irradiance += getIBLIrradiance( geometryNormal );', 'vec3 envIrradiance = getIBLIrradiance( geometryNormal ); irradiance += envIrradiance;');
swap('lights_fragment_maps', 'vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', `
		// Seen in a rough surface, the surroundings are the same blur that lights it.
		#if defined( MATTE )
			vec3 iblRadiance = envIrradiance * RECIPROCAL_PI;
		#elif defined( MATTE_ROUGH )
			vec3 iblRadiance = material.roughness > .7 ? envIrradiance * RECIPROCAL_PI : getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
		#else
			vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
		#endif`);

/** Give everything under `root` the cheapest lighting that looks the same. */
export function easeLighting(root: Object3D): void {
  root.traverse((o) => {
    const own = (o as Partial<{ material: Material | Material[] }>).material;
    for (const m of Array.isArray(own) ? own : own ? [own] : []) {
      if (!(m instanceof MeshStandardMaterial) || m instanceof MeshPhysicalMaterial || m.defines!.MATTE !== undefined || m.defines!.MATTE_ROUGH !== undefined) continue;
      // Materials that write their own shader may vary roughness from pixel to pixel.
      const varies = m.roughnessMap || m.metalness > 0.3 || m.roughness < 0.75 || (m.roughness < 1 && Object.hasOwn(m, 'onBeforeCompile'));
      m.defines![varies ? 'MATTE_ROUGH' : 'MATTE'] = '';
      m.needsUpdate = true;
    }
  });
}
