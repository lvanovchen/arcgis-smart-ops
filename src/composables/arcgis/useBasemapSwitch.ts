import { ref, watch, type ShallowRef } from 'vue'
import type Map from '@arcgis/core/Map.js'
import type { BasemapOption } from './types'

/** 常用底图，可在此扩展 */
export const DEFAULT_BASEMAPS: BasemapOption[] = [
  { id: 'topo-vector', label: '地形图', description: 'Topographic' },
  { id: 'streets-vector', label: '街道图', description: 'Streets' },
  { id: 'satellite', label: '影像图', description: 'Imagery' },
  { id: 'hybrid', label: '影像注记', description: 'Imagery with labels' },
  { id: 'dark-gray-vector', label: '深色底图', description: 'Dark gray canvas' },
  { id: 'osm', label: 'OpenStreetMap', description: 'OSM' },
]

/**
 * 底图切换：维护当前底图并写入 Map.basemap，2D / 3D 共用。
 */
export function useBasemapSwitch(map: ShallowRef<Map | null>, initialBasemap = 'topo-vector') {
  const currentBasemap = ref(initialBasemap)
  const error = ref<string | null>(null)

  function switchBasemap(id: string): boolean {
    const option = DEFAULT_BASEMAPS.find((item) => item.id === id)
    if (!option) {
      error.value = `不支持的底图：${id}`
      return false
    }
    const instance = map.value
    if (!instance || instance.destroyed) {
      error.value = '地图尚未就绪'
      return false
    }
    try {
      instance.basemap = option.id
      currentBasemap.value = option.id
      error.value = null
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      return false
    }
  }

  // Map 实例就绪后同步一次底图（构造阶段可能早于初始化完成）
  watch(
    map,
    (instance) => {
      if (instance && !instance.destroyed) {
        switchBasemap(currentBasemap.value)
      }
    },
    { immediate: true },
  )

  return {
    basemaps: DEFAULT_BASEMAPS,
    currentBasemap,
    error,
    switchBasemap,
  }
}
