import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Bakes every static mesh below `root` into material buckets. Groups that animate
// their children (player rigs, pickups, pedestrians) must not use this helper.
export function mergeStaticMeshes(root) {
  root.updateMatrixWorld(true);
  const rootInverse = root.matrixWorld.clone().invert();
  const buckets = new Map();
  const keptAttributes = ['position', 'normal', 'uv'];

  root.traverse((object) => {
    if (!object.isMesh || object.isSkinnedMesh) return;
    if (Array.isArray(object.material) || !object.geometry?.attributes?.position) return;
    if (object.userData.noMerge) return;
    const material = object.material;
    const key = [
      material.uuid,
      object.castShadow ? 1 : 0,
      object.receiveShadow ? 1 : 0,
      object.renderOrder || 0,
    ].join('|');
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material,
        castShadow: object.castShadow,
        receiveShadow: object.receiveShadow,
        renderOrder: object.renderOrder || 0,
        sources: [],
        geometries: [],
      };
      buckets.set(key, bucket);
    }
    const matrix = new THREE.Matrix4().multiplyMatrices(rootInverse, object.matrixWorld);
    let geometry = object.geometry.clone();
    for (const attribute of Object.keys(geometry.attributes)) {
      if (!keptAttributes.includes(attribute)) geometry.deleteAttribute(attribute);
    }
    if (!geometry.attributes.uv) {
      const count = geometry.attributes.position.count;
      geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (geometry.attributes.normal && geometry.index) {
      // Keep all buckets non-indexed so mergeGeometries can combine every primitive.
      geometry = geometry.toNonIndexed();
    } else if (geometry.index) {
      geometry = geometry.toNonIndexed();
    }
    geometry.applyMatrix4(matrix);
    bucket.sources.push(object);
    bucket.geometries.push(geometry);
  });

  for (const bucket of buckets.values()) {
    if (bucket.geometries.length === 0) continue;
    let merged = null;
    try {
      merged = bucket.geometries.length === 1
        ? bucket.geometries[0]
        : mergeGeometries(bucket.geometries, false);
    } catch (error) {
      console.warn('[COUNSEL RUSH] merge skipped', error);
    }
    if (!merged) {
      for (const geometry of bucket.geometries) geometry.dispose();
      continue;
    }
    if (bucket.geometries.length > 1) {
      for (const geometry of bucket.geometries) geometry.dispose();
    }
    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    mesh.renderOrder = bucket.renderOrder;
    root.add(mesh);
    for (const source of bucket.sources) source.removeFromParent();
  }

  return root;
}
