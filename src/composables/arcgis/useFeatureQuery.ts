import { onScopeDispose, ref, shallowRef, watch, type ShallowRef } from 'vue'
import Graphic from '@arcgis/core/Graphic.js'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer.js'
import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol.js'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol.js'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol.js'
import type Map from '@arcgis/core/Map.js'
import type { QueryableLayer, QueryFeatureParams, QueryResultRecord } from './types'
import type { ArcGISView } from './useArcGISMap'
import { escapeHtml, formatAttributeValue } from './utils'

const RESULT_COLOR = [249, 115, 22, 1]
const RESULT_FILL = [249, 115, 22, 0.25]

function symbolForGeometry(geometry: Graphic['geometry']) {
  if (geometry?.type === 'point' || geometry?.type === 'multipoint') {
    return new SimpleMarkerSymbol({
      style: 'circle',
      size: 8,
      color: RESULT_COLOR,
      outline: { color: '#ffffff', width: 1 },
    })
  }
  if (geometry?.type === 'polyline') {
    return new SimpleLineSymbol({ color: RESULT_COLOR, width: 2 })
  }
  return new SimpleFillSymbol({
    color: RESULT_FILL,
    outline: { color: RESULT_COLOR, width: 1.5 },
  })
}

function buildPopupTemplate(layerTitle: string, attributes: Record<string, unknown>) {
  return {
    title: layerTitle,
    content: () => {
      const rows = Object.entries(attributes)
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .slice(0, 30)
        .map(
          ([key, value]) =>
            `<div style="display:flex;gap:12px;justify-content:space-between;padding:2px 0">` +
            `<span style="color:#6b7280;flex-shrink:0">${escapeHtml(key)}</span>` +
            `<span style="text-align:right;word-break:break-all">${escapeHtml(formatAttributeValue(value))}</span>` +
            `</div>`,
        )
      return rows.length
        ? `<div style="display:flex;flex-direction:column">${rows.join('')}</div>`
        : '<div>无属性</div>'
    },
  }
}

/**
 * 要素查询：支持点击查询（点选缓冲）与当前视图范围查询，
 * 结果以 Graphic 形式展示并自动打开 Popup。
 */
export function useFeatureQuery(
  view: ShallowRef<ArcGISView | null>,
  map: ShallowRef<Map | null>,
) {
  const results = shallowRef<QueryResultRecord[]>([])
  const isQuerying = ref(false)
  const isClickQueryActive = ref(false)
  const error = ref<string | null>(null)
  const resultLayer = shallowRef<GraphicsLayer | null>(null)
  let clickHandle: { remove(): void } | null = null
  let nextId = 1

  function ensureResultLayer(): GraphicsLayer | null {
    if (resultLayer.value && !resultLayer.value.destroyed) return resultLayer.value
    const instance = map.value
    if (!instance || instance.destroyed) return null
    const layer = new GraphicsLayer({ title: '查询结果', listMode: 'hide' })
    instance.add(layer)
    resultLayer.value = layer
    return layer
  }

  async function queryFeatures(
    target: QueryableLayer,
    params: QueryFeatureParams = {},
  ): Promise<QueryResultRecord[]> {
    const currentView = view.value
    const graphicsLayer = ensureResultLayer()
    if (!currentView || currentView.destroyed || !graphicsLayer) {
      error.value = '地图尚未就绪'
      return []
    }

    isQuerying.value = true
    error.value = null
    try {
      const query = target.createQuery()
      query.where = params.where ?? '1=1'
      query.returnGeometry = params.returnGeometry ?? true
      query.outFields = params.outFields ?? ['*']
      query.num = params.maxResults ?? 100
      if (params.geometry) {
        query.geometry = params.geometry
        query.spatialRelationship = params.spatialRelationship ?? 'intersects'
        if (typeof params.distance === 'number') query.distance = params.distance
      }

      const featureSet = await target.queryFeatures(query)

      if (!params.append) {
        graphicsLayer.graphics.removeAll()
        results.value = []
      }

      const layerTitle = params.layerTitle ?? target.title ?? '查询结果'
      const records: QueryResultRecord[] = featureSet.features.map((feature) => {
        const attributes: Record<string, unknown> = { ...(feature.attributes ?? {}) }
        const graphic = new Graphic({
          geometry: feature.geometry,
          attributes,
          symbol: symbolForGeometry(feature.geometry),
          popupTemplate: buildPopupTemplate(layerTitle, attributes),
        })
        graphicsLayer.add(graphic)
        return {
          id: nextId++,
          layerTitle,
          graphic,
          attributes,
        }
      })

      results.value = params.append ? [...results.value, ...records] : records
      return records
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      throw cause
    } finally {
      isQuerying.value = false
    }
  }

  /** 查询当前视图范围 */
  async function queryByExtent(
    target: QueryableLayer,
    params: Omit<QueryFeatureParams, 'geometry'> = {},
  ): Promise<QueryResultRecord[]> {
    const extent = view.value?.extent
    if (!extent) {
      error.value = '地图尚未就绪'
      return []
    }
    return queryFeatures(target, { ...params, geometry: extent })
  }

  function disableClickQuery() {
    clickHandle?.remove()
    clickHandle = null
    isClickQueryActive.value = false
  }

  /** 开启点击查询：点击地图时按要素容差缓冲查询 */
  function enableClickQuery(target: QueryableLayer): boolean {
    disableClickQuery()
    const currentView = view.value
    if (!currentView || currentView.destroyed) {
      error.value = '地图尚未就绪'
      return false
    }

    isClickQueryActive.value = true
    clickHandle = currentView.on('click', (event) => {
      const point = currentView.toMap({ x: event.x, y: event.y })
      if (!point) return
      const tolerance = (currentView.resolution ?? 1) * 6
      void queryFeatures(target, {
        geometry: point,
        distance: tolerance,
        spatialRelationship: 'intersects',
      }).catch(() => undefined)
    })
    return true
  }

  function clearResults() {
    const layer = resultLayer.value
    if (layer && !layer.destroyed) layer.graphics.removeAll()
    results.value = []
  }

  function dispose() {
    disableClickQuery()
    const layer = resultLayer.value
    resultLayer.value = null
    if (layer && !layer.destroyed) {
      const instance = map.value
      if (instance && !instance.destroyed) {
        try {
          instance.remove(layer)
        } catch {
          // 地图已销毁时忽略
        }
      }
      layer.destroy()
    }
    results.value = []
  }

  watch(
    map,
    (instance) => {
      if (instance && !instance.destroyed) ensureResultLayer()
    },
    { immediate: true },
  )

  // 2D/3D 切换会重建 View，旧事件句柄必须失效
  watch(view, () => {
    disableClickQuery()
  })

  onScopeDispose(dispose)

  return {
    results,
    isQuerying,
    isClickQueryActive,
    error,
    resultLayer,
    queryFeatures,
    queryByExtent,
    enableClickQuery,
    disableClickQuery,
    clearResults,
    dispose,
  }
}
