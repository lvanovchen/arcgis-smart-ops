import { onScopeDispose, ref, shallowRef, watch, type ShallowRef } from 'vue'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer.js'
import type Graphic from '@arcgis/core/Graphic.js'
import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol.js'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol.js'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol.js'
import SketchViewModel from '@arcgis/core/widgets/Sketch/SketchViewModel.js'
import type Map from '@arcgis/core/Map.js'
import type { DrawRecord, DrawTool } from './types'
import type { ArcGISView } from './useArcGISMap'

const DRAW_COLOR = [16, 185, 129, 1]
const DRAW_FILL = [16, 185, 129, 0.2]

export interface UseDrawOptions {
  /** 图形绘制完成后回调，便于接入业务流程 */
  onComplete?: (record: DrawRecord) => void
}

/**
 * 绘制：支持点、线、面、矩形、圆，结果保存在独立 GraphicsLayer。
 */
export function useDraw(
  view: ShallowRef<ArcGISView | null>,
  map: ShallowRef<Map | null>,
  options: UseDrawOptions = {},
) {
  const graphicsLayer = shallowRef<GraphicsLayer | null>(null)
  const sketch = shallowRef<SketchViewModel | null>(null)
  const activeTool = ref<DrawTool | null>(null)
  const records = shallowRef<DrawRecord[]>([])
  const error = ref<string | null>(null)
  let nextId = 1

  function ensureGraphicsLayer(): GraphicsLayer | null {
    if (graphicsLayer.value && !graphicsLayer.value.destroyed) return graphicsLayer.value
    const instance = map.value
    if (!instance || instance.destroyed) return null
    const layer = new GraphicsLayer({ title: '绘制图层', listMode: 'hide' })
    instance.add(layer)
    graphicsLayer.value = layer
    return layer
  }

  function bindSketch(currentView: ArcGISView, layer: GraphicsLayer) {
    const vm = new SketchViewModel({
      view: currentView,
      layer,
      updateOnGraphicClick: true,
      pointSymbol: new SimpleMarkerSymbol({
        color: DRAW_COLOR,
        size: 9,
        outline: { color: '#ffffff', width: 1.5 },
      }),
      polylineSymbol: new SimpleLineSymbol({ color: DRAW_COLOR, width: 2.5 }),
      polygonSymbol: new SimpleFillSymbol({
        color: DRAW_FILL,
        outline: { color: DRAW_COLOR, width: 2 },
      }),
    })

    vm.on('create', (event) => {
      if (event.state === 'cancel') {
        activeTool.value = null
        return
      }
      if (event.state !== 'complete' || !event.graphic) return
      const tool = activeTool.value
      if (!tool) return
      const graphic = event.graphic as Graphic
      if (layer.graphics.indexOf(graphic) === -1) {
        layer.add(graphic)
      }
      const record: DrawRecord = { id: nextId++, tool, graphic }
      records.value = [...records.value, record]
      activeTool.value = null
      options.onComplete?.(record)
    })

    return vm
  }

  function start(tool: DrawTool): boolean {
    const vm = sketch.value
    if (!vm || vm.destroyed) {
      error.value = '地图尚未就绪'
      return false
    }
    try {
      vm.cancel()
      activeTool.value = tool
      error.value = null
      vm.create(tool)
      return true
    } catch (cause) {
      activeTool.value = null
      error.value = cause instanceof Error ? cause.message : String(cause)
      return false
    }
  }

  function stop() {
    sketch.value?.cancel()
    activeTool.value = null
  }

  function remove(id: number) {
    const record = records.value.find((item) => item.id === id)
    if (!record) return
    records.value = records.value.filter((item) => item.id !== id)
    const layer = graphicsLayer.value
    if (layer && !layer.destroyed && layer.graphics.indexOf(record.graphic) !== -1) {
      layer.remove(record.graphic)
    }
  }

  function clear() {
    stop()
    const layer = graphicsLayer.value
    if (layer && !layer.destroyed) layer.graphics.removeAll()
    records.value = []
  }

  function dispose() {
    stop()
    sketch.value?.destroy()
    sketch.value = null
    const layer = graphicsLayer.value
    graphicsLayer.value = null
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
    records.value = []
  }

  watch(
    map,
    (instance) => {
      if (instance && !instance.destroyed) ensureGraphicsLayer()
    },
    { immediate: true },
  )

  watch(
    view,
    (current) => {
      sketch.value?.destroy()
      sketch.value = null
      const layer = ensureGraphicsLayer()
      if (current && !current.destroyed && layer) {
        sketch.value = bindSketch(current, layer)
      }
    },
    { immediate: true },
  )

  onScopeDispose(dispose)

  return {
    graphicsLayer,
    records,
    activeTool,
    error,
    start,
    stop,
    remove,
    clear,
    dispose,
  }
}
