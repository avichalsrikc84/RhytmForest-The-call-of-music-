import * as THREE from 'three'
import { WORLD_CENTER } from './layout'

/**
 * Ground mist for every material in the scene.
 *
 * Replaces three.js's plain distance fog with two layers:
 *  1. The old distance fog (the dark depth between far trunks), unchanged.
 *  2. Exponential height fog integrated along the view ray: thick at the
 *     forest floor, thinning with height, so trunks sink into it while the
 *     canopy stays clear. It's light in the clearing, heavy in the deep forest,
 *     and patchy. Its strength follows the scene fog's `near` value, so the
 *     dawn keyframe (near = 12) gives a thick morning mist.
 *
 * Uses only the standard fog uniforms, so DayCycle keeps driving the colour.
 * Import once, before the first render.
 */

const DENSITY  = 0.08    // mist per metre at the forest floor (at fog near = 20)
const FALLOFF  = 0.42    // how fast it thins with height (1/m)
const MIST_MAX = 0.93    // never fully opaque
const CLEAR_IN = 9.0     // clearing radius with the lightest mist (m)
const FOREST   = 34.0    // full-strength mist from here outwards (m)

const f = (n: number) => n.toFixed(3)

THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogWorldPos;
#endif
`

THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	// world position from view space (the view matrix is a rigid transform)
	vFogWorldPos = transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[ 3 ].xyz );
#endif
`

THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogWorldPos;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
	float rfFogHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
	float rfFogNoise( vec2 p ) {
		vec2 i = floor( p ); vec2 u = fract( p ); u = u * u * ( 3.0 - 2.0 * u );
		return mix( mix( rfFogHash( i ), rfFogHash( i + vec2( 1.0, 0.0 ) ), u.x ),
		            mix( rfFogHash( i + vec2( 0.0, 1.0 ) ), rfFogHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
	}
#endif
`

THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
	#else
		// 1) Far forest depth (the original fog)
		float rfDistFog = smoothstep( fogNear, fogFar, vFogDepth );

		// 2) Ground mist along the view ray
		vec3 rfRay = vFogWorldPos - cameraPosition;
		float rfLen = length( rfRay );
		float rfR = length( vFogWorldPos.xz - vec2( ${f(WORLD_CENTER.x)}, ${f(WORLD_CENTER.z)} ) );
		float rfPatch = 0.5 + rfFogNoise( vFogWorldPos.xz * 0.06 ) * ( 0.4 + 0.9 * rfFogNoise( vFogWorldPos.xz * 0.019 + 3.7 ) );
		float rfA = ${f(DENSITY)} * ( 20.0 / max( fogNear, 2.5 ) ) * ( 1.0 - smoothstep( 24.0, 40.0, fogNear ) )
		          * mix( 0.28, 1.0, smoothstep( ${f(CLEAR_IN)}, ${f(FOREST)}, rfR ) ) * rfPatch;
		// (Down in the sunken pond the mist is no thicker than on the forest floor:
		//  heights below the floor count as the floor)
		float rfCamY = max( cameraPosition.y, 1.0 );
		float rfK = clamp( ${f(FALLOFF)} * ( max( vFogWorldPos.y, 0.0 ) - rfCamY ), -20.0, 20.0 );
		float rfInt = rfLen * ( abs( rfK ) < 1e-4 ? 1.0 : ( 1.0 - exp( - rfK ) ) / rfK );
		float rfOptical = rfA * exp( - ${f(FALLOFF)} * rfCamY ) * rfInt;
		float rfMist = ( 1.0 - exp( - rfOptical ) ) * ${f(MIST_MAX)};

		// Mist scatters a little more light than the deep fog behind it
		vec3 rfMistCol = fogColor * 1.3 + vec3( 0.012, 0.016, 0.018 );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, rfMistCol, rfMist );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, rfDistFog );
	#endif
#endif
`
