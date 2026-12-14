import type Basemap from '@arcgis/core/Basemap.js'
import type Graphic from '@arcgis/core/Graphic.js'
import type Layer from '@arcgis/core/layers/Layer.js'
import type FeatureSet from '@arcgis/core/rest/support/FeatureSet.js'
import type Query from '@arcgis/core/rest/support/Query.js'

/** 地图视图模式 */
export type ArcGISViewMode = '2d' | '3d'

/** 地图初始化参数 */
export interface MapInitOptions {
  /** 底图 id 或 Basemap 实例，默认 topo-vector */
  basemap?: string | Basemap
  /** 初始中心点 [经度, 纬度] */
  center?: [number, number]
  /** 初始缩放级别 */
  zoom?: number
  /** 初始视图模式 */
  mode?: ArcGISViewMode
  /** 是否启用弹出窗口 */
  popupEnabled?: boolean
}

/** 底图选项 */
export interface BasemapOption {
  id: string
  label: string
  description?: string
}

/** 动态图层定义 */
export interface DynamicLayerDefinition {
  id: string
  title: string
  url: string
  type: 'feature' | 'map-image'
  visible?: boolean
  opacity?: number
  /** 仅 map-image 生效：'all' 全部显示，'none' 全部隐藏，或指定子图层 id */
  sublayers?: number[] | 'all' | 'none'
}

/** 子图层状态 */
export interface SublayerState {
  id: number
  title: string
  visible: boolean
}

/** 动态图层运行状态 */
export interface DynamicLayerState {
  id: string
  title: string
  type: DynamicLayerDefinition['type']
  layer: Layer
  visible: boolean
  opacity: number
  status: 'loading' | 'loaded' | 'error'
  error: string | null
  sublayers: SublayerState[]
}

/** 测量模式 */
export type MeasureMode = 'distance' | 'area'

/** 测量记录 */
export interface MeasurementRecord {
  id: number
  mode: MeasureMode
  value: number
  text: string
  graphic: Graphic
  labelGraphic: Graphic
}

/** 绘制工具 */
export type DrawTool = 'point' | 'polyline' | 'polygon' | 'rectangle' | 'circle'

/** 绘制记录 */
export interface DrawRecord {
  id: number
  tool: DrawTool
  graphic: Graphic
}

/** 可用于查询的图层（FeatureLayer / Sublayer） */
export interface QueryableLayer {
  title?: string
  createQuery(): Query
  queryFeatures(params: Query): Promise<FeatureSet>
}

/** 查询参数 */
export interface QueryFeatureParams {
  where?: string
  geometry?: Query['geometry']
  spatialRelationship?: Query['spatialRelationship']
  /** 缓冲区距离，单位为地图单位 */
  distance?: number
  outFields?: string[]
  maxResults?: number
  returnGeometry?: boolean
  /** 自定义结果标题 */
  layerTitle?: string
  /** 是否追加到已有结果，默认覆盖 */
  append?: boolean
}

/** 查询结果记录 */
export interface QueryResultRecord {
  id: number
  layerTitle: string
  graphic: Graphic
  attributes: Record<string, unknown>
}
