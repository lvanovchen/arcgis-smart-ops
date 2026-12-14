import { ref, shallowRef } from 'vue'
import esriConfig from '@arcgis/core/config.js'
import Map from '@arcgis/core/Map.js'
import MapView from '@arcgis/core/views/MapView.js'
import SceneView from '@arcgis/core/views/SceneView.js'
import type { ArcGISViewMode, MapInitOptions } from './types'

export type ArcGISView = MapView | SceneView

/**
 * 地图核心：负责 Map / MapView / SceneView 的创建、就绪状态、2D/3D 切换与销毁。
 * 图层统一挂在 Map 上，因此切换视图不会丢失图层与图形。
 */
export function useArcGISMap(options: MapInitOptions = {}) {
  const container = ref<HTMLDivElement | null>(null)
  const map = shallowRef<Map | null>(null)
  const view = shallowRef<ArcGISView | null>(null)
  const mode = ref<ArcGISViewMode>(options.mode ?? '2d')
  const isReady = ref(false)
  const isLoading = ref(false)
  const error = ref<string | null>(null)
  const warning = ref<string | null>(null)

  /** 底图服务不可用时避免页面永久停留在加载态 */
  const READY_TIMEOUT_MS = 15_000

  let center: [number, number] = options.center ?? [121.4737, 31.2304]
  let zoom = options.zoom ?? 10
  let initToken = 0

  function applyApiKey() {
    const apiKey = import.meta.env.VITE_ARCGIS_API_KEY as string | undefined
    if (apiKey && apiKey !== 'your_api_key_here') {
      esriConfig.apiKey = apiKey
    }
  }

  function createView(target: ArcGISViewMode): ArcGISView {
    const element = container.value
    const mapInstance = map.value
    if (!element || !mapInstance) {
      throw new Error('地图容器或 Map 实例尚未就绪')
    }
    const common = {
      container: element,
      map: mapInstance,
      center,
      zoom,
      popupEnabled: options.popupEnabled ?? true,
    }
    const nextView = target === '3d' ? new SceneView(common) : new MapView(common)
    return nextView
  }

  function captureViewpoint() {
    const current = view.value
    if (!current || current.destroyed) return
    if (current.center) {
      center = [current.center.x, current.center.y]
    }
    if (typeof current.zoom === 'number') {
      zoom = current.zoom
    }
  }

  async function waitUntilReady(nextView: ArcGISView, token: number) {
    const whenPromise = nextView.when()
    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeoutPromise = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true
        resolve()
      }, READY_TIMEOUT_MS)
    })
    try {
      await Promise.race([whenPromise, timeoutPromise])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
    if (timedOut && token === initToken) {
      whenPromise.catch(() => undefined)
      warning.value = '底图服务响应超时，已启用基础交互，请检查网络或 ArcGIS API Key'
    }
  }

  /** 按级别缩放，兼容 2D / 3D */
  async function zoomBy(delta: number) {
    const current = view.value
    if (!current || current.destroyed) return
    const targetZoom = Math.max(0, Math.min(21, (current.zoom ?? 0) + delta))
    try {
      await current.goTo({ zoom: targetZoom })
    } catch {
      // 用户快速拖动导致动画中断时忽略
    }
  }

  function zoomIn() {
    return zoomBy(1)
  }

  function zoomOut() {
    return zoomBy(-1)
  }

  /** 初始化地图，可重复调用 */
  async function initialize(): Promise<ArcGISView> {
    if (view.value && !view.value.destroyed) return view.value
    if (!container.value) throw new Error('地图容器尚未挂载')

    applyApiKey()
    isLoading.value = true
    error.value = null
    warning.value = null
    const token = ++initToken

    try {
      if (!map.value || map.value.destroyed) {
        map.value = new Map({ basemap: options.basemap ?? 'topo-vector' })
      }
      const nextView = createView(mode.value)
      view.value = nextView
      await waitUntilReady(nextView, token)
      if (token === initToken) isReady.value = true
      return nextView
    } catch (cause) {
      if (token === initToken) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        isReady.value = false
      }
      throw cause
    } finally {
      if (token === initToken) isLoading.value = false
    }
  }

  /** 在 2D 与 3D 之间切换，保留中心点与缩放级别 */
  async function switchMode(target: ArcGISViewMode): Promise<ArcGISView | null> {
    if (target === mode.value) return view.value
    if (!map.value || !container.value) {
      mode.value = target
      return null
    }

    captureViewpoint()
    const token = ++initToken
    isReady.value = false
    isLoading.value = true
    error.value = null
    warning.value = null

    const previous = view.value
    view.value = null
    if (previous && !previous.destroyed) {
      // 5.x 中 view.destroy() 会连带销毁 map，切换前先解绑以复用 Map 与图层
      previous.map = null
      previous.destroy()
    }
    mode.value = target

    try {
      const nextView = createView(target)
      view.value = nextView
      await waitUntilReady(nextView, token)
      if (token === initToken) isReady.value = true
      return nextView
    } catch (cause) {
      if (token === initToken) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        isReady.value = false
      }
      throw cause
    } finally {
      if (token === initToken) isLoading.value = false
    }
  }

  /** 销毁视图与地图，释放 WebGL / 事件资源 */
  function destroy() {
    initToken++
    isReady.value = false
    isLoading.value = false
    warning.value = null
    const currentView = view.value
    const currentMap = map.value
    view.value = null
    map.value = null
    if (currentView && !currentView.destroyed) {
      currentView.map = null
      currentView.destroy()
    }
    if (currentMap && !currentMap.destroyed) currentMap.destroy()
  }

  return {
    container,
    map,
    view,
    mode,
    isReady,
    isLoading,
    error,
    warning,
    initialize,
    switchMode,
    zoomIn,
    zoomOut,
    destroy,
  }
}
