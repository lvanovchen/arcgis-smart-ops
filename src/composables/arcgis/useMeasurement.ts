import { onScopeDispose, ref, shallowRef, watch, type ShallowRef } from 'vue'
import Graphic from '@arcgis/core/Graphic.js'
import Point from '@arcgis/core/geometry/Point.js'
import * as geodeticAreaOperator from '@arcgis/core/geometry/operators/geodeticAreaOperator.js'
import * as geodeticLengthOperator from '@arcgis/core/geometry/operators/geodeticLengthOperator.js'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer.js'
import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol.js'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol.js'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol.js'
import TextSymbol from '@arcgis/core/symbols/TextSymbol.js'
import SketchViewModel from '@arcgis/core/widgets/Sketch/SketchViewModel.js'
import type Map from '@arcgis/core/Map.js'
import type { MeasurementRecord, MeasureMode } from './types'
import type { ArcGISView } from './useArcGISMap'
import { formatArea, formatLength } from './utils'

type GraphicGeometry = Graphic['geometry']

const LINE_COLOR = [37, 99, 235, 1]
const FILL_COLOR = [37, 99, 235, 0.18]
const LABEL_COLOR = '#1d4ed8'

function createLabelSymbol(text: string): TextSymbol {
  return new TextSymbol({
    text,
    color: LABEL_COLOR,
    haloColor: '#ffffff',
    haloSize: 1.5,
    font: { size: 12, weight: 'bold' },
  })
}

function labelPoint(geometry: GraphicGeometry): Point | null {
  if (!geometry) return null
  if (geometry.type === 'polyline') {
    const path = geometry.paths.at(-1)
    const last = path?.at(-1)
    if (last) {
      return new Point({ x: last[0], y: last[1], spatialReference: geometry.spatialReference })
    }
    return geometry.extent?.center ?? null
  }
  if (geometry.type === 'polygon') {
    return geometry.centroid ?? geometry.extent?.center ?? null
  }
  if (geometry.type === 'point') {
    return geometry
  }
  return geometry.extent?.center ?? null
}

function measureGeometry(mode: MeasureMode, geometry: GraphicGeometry): number {
  if (!geometry) return 0
  if (mode === 'distance') {
    const length = geodeticLengthOperator.execute(geometry, { unit: 'meters' })
    return Number.isFinite(length) ? length : 0
  }
  const area = geodeticAreaOperator.execute(geometry, { unit: 'square-meters' })
  return Number.isFinite(area) ? Math.abs(area) : 0
}

function formatMeasure(mode: MeasureMode, value: number): string {
  return mode === 'distance' ? formatLength(value) : formatArea(value)
}

// 5.x 几何算子需要先 load 依赖，首次测量前加载一次
let operatorsPromise: Promise<void> | null = null
function ensureOperators(): Promise<void> {
  if (!operatorsPromise) {
    operatorsPromise = Promise.all([
      geodeticLengthOperator.load(),
      geodeticAreaOperator.load(),
    ]).then(() => undefined)
  }
  return operatorsPromise
}

/**
 * 测量：基于 SketchViewModel + geometryEngine，支持距离与面积，
 * 图形与数值标签保存在独立 GraphicsLayer 中。
 */
export function useMeasurement(view: ShallowRef<ArcGISView | null>, map: ShallowRef<Map | null>) {
  const graphicsLayer = shallowRef<GraphicsLayer | null>(null)
  const sketch = shallowRef<SketchViewModel | null>(null)
  const activeMode = ref<MeasureMode | null>(null)
  const records = shallowRef<MeasurementRecord[]>([])
  const error = ref<string | null>(null)
  let nextId = 1

  function ensureGraphicsLayer(): GraphicsLayer | null {
    if (graphicsLayer.value && !graphicsLayer.value.destroyed) return graphicsLayer.value
    const instance = map.value
    if (!instance || instance.destroyed) return null
    const layer = new GraphicsLayer({ title: '测量图层', listMode: 'hide' })
    instance.add(layer)
    graphicsLayer.value = layer
    return layer
  }

  function refreshRecord(graphic: Graphic) {
    const record = records.value.find((item) => item.graphic === graphic)
    if (!record) return
    const value = measureGeometry(record.mode, graphic.geometry)
    const text = formatMeasure(record.mode, value)
    record.labelGraphic.symbol = createLabelSymbol(text)
    record.labelGraphic.geometry = labelPoint(graphic.geometry)
    records.value = records.value.map((item) => (item === record ? { ...item, value, text } : item))
  }

  function finalizeGraphic(graphic: Graphic, layer: GraphicsLayer) {
    const targetMode = activeMode.value
    if (!targetMode) return
    if (layer.graphics.indexOf(graphic) === -1) {
      layer.add(graphic)
    }
    const value = measureGeometry(targetMode, graphic.geometry)
    const text = formatMeasure(targetMode, value)
    const labelGraphic = new Graphic({
      geometry: labelPoint(graphic.geometry),
      symbol: createLabelSymbol(text),
    })
    layer.add(labelGraphic)
    records.value = [
      ...records.value,
      {
        id: nextId++,
        mode: targetMode,
        value,
        text,
        graphic,
        labelGraphic,
      },
    ]
    activeMode.value = null
  }

  function bindSketch(currentView: ArcGISView, layer: GraphicsLayer) {
    const vm = new SketchViewModel({
      view: currentView,
      layer,
      updateOnGraphicClick: false,
      pointSymbol: new SimpleMarkerSymbol({
        color: LINE_COLOR,
        size: 8,
        outline: { color: '#ffffff', width: 1 },
      }),
      polylineSymbol: new SimpleLineSymbol({ color: LINE_COLOR, width: 2.5 }),
      polygonSymbol: new SimpleFillSymbol({
        color: FILL_COLOR,
        outline: { color: LINE_COLOR, width: 2 },
      }),
    })

    vm.on('create', (event) => {
      if (event.state === 'cancel') {
        activeMode.value = null
        return
      }
      if (event.state !== 'complete' || !event.graphic) return
      finalizeGraphic(event.graphic as Graphic, layer)
    })

    vm.on('update', (event) => {
      if (event.state !== 'complete') return
      event.graphics.forEach((graphic) => refreshRecord(graphic as Graphic))
    })

    return vm
  }

  async function start(targetMode: MeasureMode): Promise<boolean> {
    const vm = sketch.value
    if (!vm || vm.destroyed) {
      error.value = '地图尚未就绪'
      return false
    }
    try {
      await ensureOperators()
      if (vm.destroyed) return false
      vm.cancel()
      activeMode.value = targetMode
      error.value = null
      vm.create(targetMode === 'distance' ? 'polyline' : 'polygon')
      return true
    } catch (cause) {
      activeMode.value = null
      error.value = cause instanceof Error ? cause.message : String(cause)
      return false
    }
  }

  function stop() {
    sketch.value?.cancel()
    activeMode.value = null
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

  // 2D/3D 切换会重建 View，SketchViewModel 必须重新绑定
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
    activeMode,
    error,
    start,
    stop,
    clear,
    dispose,
  }
}
