import { markRaw, onScopeDispose, shallowReactive, shallowRef, type ShallowRef } from 'vue'
import FeatureLayer from '@arcgis/core/layers/FeatureLayer.js'
import MapImageLayer from '@arcgis/core/layers/MapImageLayer.js'
import type Layer from '@arcgis/core/layers/Layer.js'
import type Map from '@arcgis/core/Map.js'
import type {
  DynamicLayerDefinition,
  DynamicLayerState,
  QueryableLayer,
  SublayerState,
} from './types'

function toMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/**
 * 动态图层：按需创建、异步加载、显隐/透明度控制、子图层开关与移除。
 * 支持 FeatureLayer 与 MapImageLayer（含子图层动态加载）。
 */
export function useDynamicLayers(map: ShallowRef<Map | null>) {
  const layerStates = shallowRef<DynamicLayerState[]>([])
  const error = shallowRef<string | null>(null)

  function createLayer(def: DynamicLayerDefinition): Layer {
    if (def.type === 'map-image') {
      return new MapImageLayer({
        id: def.id,
        title: def.title,
        url: def.url,
        visible: def.visible ?? true,
        opacity: def.opacity ?? 1,
      })
    }
    return new FeatureLayer({
      id: def.id,
      title: def.title,
      url: def.url,
      visible: def.visible ?? true,
      opacity: def.opacity ?? 1,
      outFields: ['*'],
    })
  }

  function applySublayers(
    state: DynamicLayerState,
    layer: MapImageLayer,
    def: DynamicLayerDefinition,
  ) {
    const sublayers: SublayerState[] = []
    layer.sublayers?.forEach((sublayer) => {
      if (def.sublayers === 'none') {
        sublayer.visible = false
      } else if (Array.isArray(def.sublayers)) {
        sublayer.visible = def.sublayers.includes(sublayer.id)
      } else {
        sublayer.visible = true
      }
      sublayers.push({
        id: sublayer.id,
        title: sublayer.title ?? `子图层 ${sublayer.id}`,
        visible: sublayer.visible,
      })
    })
    state.sublayers = sublayers
  }

  /** 按需添加图层：先入图、再异步 load，状态实时反映到 UI */
  async function addLayer(def: DynamicLayerDefinition): Promise<DynamicLayerState> {
    const existing = layerStates.value.find((state) => state.id === def.id)
    if (existing) return existing

    const instance = map.value
    if (!instance || instance.destroyed) {
      throw new Error('地图尚未初始化，无法添加图层')
    }

    const layer = markRaw(createLayer(def))
    const state = shallowReactive<DynamicLayerState>({
      id: def.id,
      title: def.title,
      type: def.type,
      layer,
      visible: layer.visible,
      opacity: layer.opacity,
      status: 'loading',
      error: null,
      sublayers: [],
    })

    layerStates.value = [...layerStates.value, state]
    // 动态图层置于最底层，避免遮挡测量/绘制/查询图形
    instance.add(layer, 0)

    try {
      await layer.load()
      if (layer.destroyed) return state
      state.status = 'loaded'
      if (layer instanceof MapImageLayer) {
        applySublayers(state, layer, def)
      }
    } catch (cause) {
      state.status = 'error'
      state.error = toMessage(cause)
      error.value = state.error
    }

    return state
  }

  function findState(id: string): DynamicLayerState | undefined {
    return layerStates.value.find((state) => state.id === id)
  }

  function setLayerVisible(id: string, visible: boolean) {
    const state = findState(id)
    if (!state) return
    state.visible = visible
    if (!state.layer.destroyed) state.layer.visible = visible
  }

  function setLayerOpacity(id: string, opacity: number) {
    const state = findState(id)
    if (!state) return
    const value = Math.min(1, Math.max(0, opacity))
    state.opacity = value
    if (!state.layer.destroyed) state.layer.opacity = value
  }

  function setSublayerVisible(layerId: string, sublayerId: number, visible: boolean) {
    const state = findState(layerId)
    if (!state) return
    const layer = state.layer
    if (!(layer instanceof MapImageLayer)) return
    const sublayer = layer.findSublayerById(sublayerId)
    if (!sublayer) return
    sublayer.visible = visible
    state.sublayers = state.sublayers.map((item) =>
      item.id === sublayerId ? { ...item, visible } : item,
    )
  }

  function removeLayer(id: string): boolean {
    const index = layerStates.value.findIndex((state) => state.id === id)
    if (index === -1) return false
    const state = layerStates.value[index]
    layerStates.value = layerStates.value.filter((item) => item.id !== id)
    const instance = map.value
    if (instance && !instance.destroyed) {
      try {
        instance.remove(state.layer)
      } catch {
        // 地图已销毁时忽略
      }
    }
    if (!state.layer.destroyed) state.layer.destroy()
    return true
  }

  function clear() {
    const ids = layerStates.value.map((state) => state.id)
    ids.forEach((id) => removeLayer(id))
  }

  function getLayerState(id: string): DynamicLayerState | undefined {
    return findState(id)
  }

  /** 获取可查询对象：要素图层本身，或地图服务的指定子图层 */
  function getQueryableLayer(layerId: string, sublayerId?: number): QueryableLayer | null {
    const state = findState(layerId)
    if (!state) return null
    if (state.type === 'map-image' && typeof sublayerId === 'number') {
      const layer = state.layer as MapImageLayer
      const sublayer = layer.findSublayerById(sublayerId)
      return sublayer ? (sublayer as unknown as QueryableLayer) : null
    }
    return state.layer as unknown as QueryableLayer
  }

  function hasLayer(id: string): boolean {
    return layerStates.value.some((state) => state.id === id)
  }

  onScopeDispose(clear)

  return {
    layerStates,
    error,
    addLayer,
    removeLayer,
    clear,
    setLayerVisible,
    setLayerOpacity,
    setSublayerVisible,
    getLayerState,
    getQueryableLayer,
    hasLayer,
  }
}
