<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import {
  Aim,
  Close,
  Delete,
  EditPen,
  Files,
  Location,
  MapLocation,
  Minus,
  Odometer,
  Plus,
  Search,
  View,
} from '@element-plus/icons-vue'
import {
  formatAttributeValue,
  useArcGISMap,
  useBasemapSwitch,
  useDraw,
  useDynamicLayers,
  useFeatureQuery,
  useMeasurement,
} from '../composables/arcgis'
import type {
  ArcGISViewMode,
  DrawTool,
  DynamicLayerDefinition,
  MeasureMode,
  QueryableLayer,
  QueryResultRecord,
} from '../composables/arcgis'

type PanelTab = 'layers' | 'query' | 'measure'

const WORLD_CITIES_LAYER: DynamicLayerDefinition = {
  id: 'world-cities',
  title: '世界城市 World Cities',
  type: 'feature',
  url: 'https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/World_Cities/FeatureServer/0',
}

const USA_SERVICE_LAYER: DynamicLayerDefinition = {
  id: 'usa-service',
  title: '美国示例服务 USA',
  type: 'map-image',
  url: 'https://sampleserver6.arcgisonline.com/arcgis/rest/services/USA/MapServer',
  visible: false,
  sublayers: 'all',
}

const viewModeOptions = [
  { label: '2D', value: '2d' },
  { label: '3D', value: '3d' },
]

const drawTools: { label: string; value: DrawTool }[] = [
  { label: '点', value: 'point' },
  { label: '线', value: 'polyline' },
  { label: '面', value: 'polygon' },
  { label: '矩形', value: 'rectangle' },
  { label: '圆', value: 'circle' },
]

const measureLabels: Record<MeasureMode, string> = {
  distance: '距离',
  area: '面积',
}

const statusLabels = {
  loading: '加载中',
  loaded: '已加载',
  error: '加载失败',
} as const

const {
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
} = useArcGISMap({
  center: [121.4737, 31.2304],
  zoom: 10,
  mode: '2d',
  basemap: 'osm',
})

const { basemaps, currentBasemap, switchBasemap } = useBasemapSwitch(map, 'osm')

const {
  records: measureRecords,
  activeMode: measuringMode,
  start: startMeasure,
  stop: stopMeasure,
  clear: clearMeasure,
} = useMeasurement(view, map)

const {
  records: drawRecords,
  activeTool: drawingTool,
  start: startDraw,
  stop: stopDraw,
  clear: clearDraw,
} = useDraw(view, map)

const {
  results: queryResults,
  isQuerying,
  isClickQueryActive,
  error: queryError,
  enableClickQuery,
  disableClickQuery,
  queryByExtent,
  clearResults,
} = useFeatureQuery(view, map)

const {
  layerStates,
  addLayer,
  removeLayer,
  setLayerVisible,
  setLayerOpacity,
  setSublayerVisible,
  getQueryableLayer,
  hasLayer,
} = useDynamicLayers(map)

interface QueryTargetOption {
  value: string
  label: string
  layerId: string
  sublayerId?: number
}

const panelOpen = ref(
  typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1024px)').matches,
)
const activeTab = ref<PanelTab>('layers')
const selectedQueryTarget = ref('')
const queryTargets = computed<QueryTargetOption[]>(() => {
  const options: QueryTargetOption[] = []
  for (const state of layerStates.value) {
    if (state.status !== 'loaded') continue
    if (state.type === 'feature') {
      options.push({ value: state.id, label: state.title, layerId: state.id })
      continue
    }
    for (const sublayer of state.sublayers) {
      options.push({
        value: `${state.id}:${sublayer.id}`,
        label: `${state.title} / ${sublayer.title}`,
        layerId: state.id,
        sublayerId: sublayer.id,
      })
    }
  }
  return options
})

const activeQueryTarget = computed(() => {
  return queryTargets.value.find((option) => option.value === selectedQueryTarget.value) ?? null
})

const panelTabs = computed<{ key: PanelTab; label: string; count: number }[]>(() => [
  { key: 'layers', label: '图层', count: layerStates.value.length },
  { key: 'query', label: '结果', count: queryResults.value.length },
  { key: 'measure', label: '测量', count: measureRecords.value.length },
])

function openPanel(tab?: PanelTab) {
  panelOpen.value = true
  if (tab) activeTab.value = tab
}

function statusTextClass(status: 'loading' | 'loaded' | 'error') {
  if (status === 'loaded') return 'text-emerald-600'
  if (status === 'error') return 'text-red-600'
  return 'text-amber-600'
}

function statusDotClass(status: 'loading' | 'loaded' | 'error') {
  if (status === 'loaded') return 'bg-emerald-500'
  if (status === 'error') return 'bg-red-500'
  return 'bg-amber-500'
}

function resetInteractions() {
  stopMeasure()
  stopDraw()
  disableClickQuery()
}

function resolveQueryTarget(): QueryableLayer | null {
  const option = activeQueryTarget.value
  if (!option) return null
  return getQueryableLayer(option.layerId, option.sublayerId)
}

async function handleViewModeChange(value: string | number | boolean) {
  const next: ArcGISViewMode = value === '3d' ? '3d' : '2d'
  if (next === mode.value) return
  resetInteractions()
  try {
    await switchMode(next)
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : '2D/3D 切换失败')
  }
}

function handleBasemapChange(value: string) {
  if (!switchBasemap(value)) {
    ElMessage.warning('底图切换失败，请检查 ArcGIS API Key 配置')
  }
}

function toggleMeasure(target: MeasureMode) {
  if (measuringMode.value === target) {
    stopMeasure()
    return
  }
  stopDraw()
  disableClickQuery()
  void startMeasure(target).then((ok) => {
    if (!ok) ElMessage.warning('地图尚未就绪，请稍候')
  })
}

function toggleDraw(tool: DrawTool) {
  if (drawingTool.value === tool) {
    stopDraw()
    return
  }
  stopMeasure()
  disableClickQuery()
  if (!startDraw(tool)) {
    ElMessage.warning('地图尚未就绪，请稍候')
  }
}

function toggleClickQuery() {
  if (isClickQueryActive.value) {
    disableClickQuery()
    return
  }
  const target = resolveQueryTarget()
  if (!target) {
    ElMessage.warning('请先添加并加载可查询的图层')
    return
  }
  stopMeasure()
  stopDraw()
  if (!enableClickQuery(target)) {
    ElMessage.warning('地图尚未就绪')
    return
  }
  openPanel('query')
}

async function handleQueryExtent() {
  const target = resolveQueryTarget()
  if (!target) {
    ElMessage.warning('请先添加并加载可查询的图层')
    return
  }
  stopMeasure()
  stopDraw()
  disableClickQuery()
  try {
    const records = await queryByExtent(target)
    openPanel('query')
    if (!records.length) {
      ElMessage.info('当前视图范围内没有查询结果')
    } else {
      ElMessage.success(`查询到 ${records.length} 条记录`)
    }
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : '查询失败')
  }
}

async function handleAddLayer(def: DynamicLayerDefinition) {
  try {
    const state = await addLayer(def)
    if (state.status === 'error') {
      ElMessage.error(`${def.title} 加载失败：${state.error ?? '未知错误'}`)
      return
    }
    if (!selectedQueryTarget.value) {
      selectedQueryTarget.value = def.id
    }
    ElMessage.success(`${def.title} 已加载`)
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : '图层加载失败')
  }
}

function handleRemoveLayer(id: string) {
  if (selectedQueryTarget.value === id || selectedQueryTarget.value.startsWith(`${id}:`)) {
    selectedQueryTarget.value = ''
  }
  removeLayer(id)
}

function previewAttributes(record: QueryResultRecord): { key: string; value: string }[] {
  return Object.entries(record.attributes)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .slice(0, 4)
    .map(([key, value]) => ({ key, value: formatAttributeValue(value) }))
}

function focusResult(record: QueryResultRecord) {
  if (!view.value || !record.graphic.geometry) return
  void view.value.goTo(record.graphic.geometry)
}

onMounted(async () => {
  if (!container.value) {
    ElMessage.error('地图容器未挂载')
    return
  }
  try {
    await initialize()
    const state = await addLayer(WORLD_CITIES_LAYER)
    if (state.status === 'loaded') {
      selectedQueryTarget.value = WORLD_CITIES_LAYER.id
    }
  } catch {
    // 初始化失败信息已写入 error，由页面顶部提示
  }
})

onUnmounted(() => {
  destroy()
})
</script>

<template>
  <div class="map-page flex h-full flex-col gap-4 p-4 lg:p-6">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div class="flex items-center gap-3">
        <div
          class="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm"
        >
          <el-icon :size="22"><MapLocation /></el-icon>
        </div>
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-900">地图工作台</h1>
          <p class="mt-0.5 text-sm text-slate-500">
            底图切换 · 二三维联动 · 测量 · 绘制 · 空间查询 · 动态图层
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          class="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm"
        >
          <span class="relative flex h-2 w-2">
            <span
              v-if="isReady"
              class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden"
            ></span>
            <span
              class="relative inline-flex h-2 w-2 rounded-full"
              :class="isReady ? 'bg-emerald-500' : 'bg-amber-500'"
            ></span>
          </span>
          {{ isReady ? '地图已就绪' : '地图加载中' }}
        </span>
        <span
          class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm"
        >
          <el-icon :size="14"><View /></el-icon>
          {{ mode === '3d' ? '3D 场景' : '2D 地图' }}
        </span>
        <span
          class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm"
        >
          {{ layerStates.length }} 个图层
        </span>
      </div>
    </header>

    <el-alert
      v-if="error"
      :title="error"
      type="error"
      show-icon
      :closable="false"
      class="!rounded-xl"
    />
    <el-alert
      v-if="warning"
      :title="warning"
      type="warning"
      show-icon
      :closable="false"
      class="!rounded-xl"
    />

    <div
      class="map-shell relative min-h-[520px] flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm"
    >
      <div
        class="pointer-events-none absolute inset-0 opacity-40 [background-image:linear-gradient(#e2e8f0_1px,transparent_1px),linear-gradient(90deg,#e2e8f0_1px,transparent_1px)] [background-size:32px_32px]"
      ></div>
      <div ref="container" class="absolute inset-0"></div>

      <div
        v-if="isLoading"
        class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-slate-900/5 backdrop-blur-[1px]"
        role="status"
        aria-live="polite"
      >
        <span
          class="h-9 w-9 animate-spin rounded-full border-[3px] border-blue-200 border-t-blue-600"
        ></span>
        <span class="rounded-full bg-white/90 px-3 py-1 text-sm font-medium text-slate-600 shadow-sm">
          地图加载中…
        </span>
      </div>

      <div
        class="map-chrome absolute left-3 top-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-2xl p-2 shadow-lg lg:left-4 lg:top-4"
      >
        <el-select
          :model-value="currentBasemap"
          size="large"
          class="w-36"
          aria-label="选择底图"
          @change="handleBasemapChange"
        >
          <template #prefix>
            <el-icon><MapLocation /></el-icon>
          </template>
          <el-option v-for="item in basemaps" :key="item.id" :label="item.label" :value="item.id" />
        </el-select>

        <span class="hidden h-6 w-px bg-slate-200 sm:block"></span>

        <el-segmented
          :model-value="mode"
          :options="viewModeOptions"
          size="large"
          @change="handleViewModeChange"
        />

        <span class="hidden h-6 w-px bg-slate-200 sm:block"></span>

        <el-tooltip content="放大地图" placement="bottom">
          <el-button circle size="large" aria-label="放大地图" @click="zoomIn">
            <el-icon><Plus /></el-icon>
          </el-button>
        </el-tooltip>
        <el-tooltip content="缩小地图" placement="bottom">
          <el-button circle size="large" aria-label="缩小地图" @click="zoomOut">
            <el-icon><Minus /></el-icon>
          </el-button>
        </el-tooltip>

        <button
          type="button"
          class="flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors duration-200 hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 lg:hidden"
          :aria-expanded="panelOpen"
          aria-controls="map-side-panel"
          @click="panelOpen = !panelOpen"
        >
          <el-icon :size="16"><Files /></el-icon>
          <span>内容</span>
          <span
            class="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600"
          >
            {{ layerStates.length }}
          </span>
        </button>
      </div>

      <div
        class="map-chrome absolute left-3 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1 rounded-2xl p-1.5 shadow-lg lg:left-4"
      >
        <el-popover placement="right" :width="252" trigger="click" popper-class="map-popover">
          <template #reference>
            <button
              type="button"
              class="map-tool"
              :class="{ 'is-active': !!measuringMode }"
              aria-label="测量工具"
            >
              <el-icon :size="20"><Odometer /></el-icon>
              <span v-if="measureRecords.length" class="map-tool__badge">
                {{ measureRecords.length }}
              </span>
            </button>
          </template>

          <div class="space-y-3">
            <div class="flex items-center justify-between">
              <p class="text-sm font-semibold text-slate-800">测量</p>
              <span class="text-xs text-slate-500">{{ measureRecords.length }} 条结果</span>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <el-button
                :type="measuringMode === 'distance' ? 'primary' : 'default'"
                @click="toggleMeasure('distance')"
              >
                距离
              </el-button>
              <el-button
                :type="measuringMode === 'area' ? 'primary' : 'default'"
                @click="toggleMeasure('area')"
              >
                面积
              </el-button>
            </div>
            <div class="flex items-end justify-between gap-2">
              <p class="text-xs leading-5 text-slate-600">在图上单击加点，双击结束测量</p>
              <el-button text size="small" :disabled="!measureRecords.length" @click="clearMeasure">
                清除
              </el-button>
            </div>
          </div>
        </el-popover>

        <el-popover placement="right" :width="252" trigger="click" popper-class="map-popover">
          <template #reference>
            <button
              type="button"
              class="map-tool"
              :class="{ 'is-active': !!drawingTool }"
              aria-label="绘制工具"
            >
              <el-icon :size="20"><EditPen /></el-icon>
              <span v-if="drawRecords.length" class="map-tool__badge">{{ drawRecords.length }}</span>
            </button>
          </template>

          <div class="space-y-3">
            <div class="flex items-center justify-between">
              <p class="text-sm font-semibold text-slate-800">绘制</p>
              <span class="text-xs text-slate-500">{{ drawRecords.length }} 个图形</span>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <el-button
                v-for="tool in drawTools"
                :key="tool.value"
                :type="drawingTool === tool.value ? 'primary' : 'default'"
                @click="toggleDraw(tool.value)"
              >
                {{ tool.label }}
              </el-button>
            </div>
            <div class="flex items-end justify-between gap-2">
              <p class="text-xs leading-5 text-slate-600">矩形与圆在 2D / 3D 下均可用</p>
              <el-button text size="small" :disabled="!drawRecords.length" @click="clearDraw">
                清空
              </el-button>
            </div>
          </div>
        </el-popover>

        <el-popover placement="right" :width="292" trigger="click" popper-class="map-popover">
          <template #reference>
            <button
              type="button"
              class="map-tool"
              :class="{ 'is-active': isClickQueryActive }"
              aria-label="查询工具"
            >
              <el-icon :size="20"><Search /></el-icon>
              <span v-if="queryResults.length" class="map-tool__badge">
                {{ queryResults.length }}
              </span>
            </button>
          </template>

          <div class="space-y-3">
            <div class="flex items-center justify-between">
              <p class="text-sm font-semibold text-slate-800">查询</p>
              <span class="text-xs text-slate-500">{{ queryResults.length }} 条结果</span>
            </div>
            <el-select
              v-model="selectedQueryTarget"
              class="w-full"
              placeholder="选择查询图层"
              aria-label="选择查询图层"
            >
              <el-option
                v-for="option in queryTargets"
                :key="option.value"
                :label="option.label"
                :value="option.value"
              />
            </el-select>
            <div class="grid grid-cols-2 gap-2">
              <el-button
                :type="isClickQueryActive ? 'primary' : 'default'"
                :loading="isQuerying"
                @click="toggleClickQuery"
              >
                点击查询
              </el-button>
              <el-button :loading="isQuerying" @click="handleQueryExtent">当前范围</el-button>
            </div>
            <div class="flex items-end justify-between gap-2">
              <p class="text-xs leading-5 text-slate-600">点击地图查询要素，结果显示在右侧面板</p>
              <el-button text size="small" :disabled="!queryResults.length" @click="clearResults">
                清空
              </el-button>
            </div>
            <el-alert
              v-if="queryError"
              :title="queryError"
              type="error"
              :closable="false"
              class="!rounded-lg"
            />
          </div>
        </el-popover>
      </div>

      <button
        type="button"
        class="map-chrome absolute right-3 top-3 z-20 hidden h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-slate-700 shadow-lg transition-colors duration-200 hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 lg:right-4 lg:top-4 lg:flex"
        :aria-expanded="panelOpen"
        aria-controls="map-side-panel"
        @click="panelOpen = !panelOpen"
      >
        <el-icon :size="18"><Files /></el-icon>
        <span class="hidden sm:inline">地图内容</span>
        <span class="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
          {{ layerStates.length }}
        </span>
      </button>

      <transition name="map-panel">
        <aside
          v-if="panelOpen"
          id="map-side-panel"
          class="map-chrome absolute right-3 top-32 z-20 flex max-h-[calc(100%-9.5rem)] w-[340px] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-2xl shadow-xl lg:right-4 lg:top-20 lg:max-h-[calc(100%-5.5rem)]"
        >
          <div class="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 py-3">
            <div>
              <p class="text-sm font-semibold text-slate-900">地图内容</p>
              <p class="mt-0.5 text-xs text-slate-500">
                {{ layerStates.length }} 个图层 · {{ queryResults.length }} 条查询结果
              </p>
            </div>
            <el-button text circle size="small" aria-label="关闭面板" @click="panelOpen = false">
              <el-icon><Close /></el-icon>
            </el-button>
          </div>

          <div class="flex gap-1 px-3 pt-3" role="tablist" aria-label="地图内容分类">
            <button
              v-for="tab in panelTabs"
              :key="tab.key"
              type="button"
              role="tab"
              :aria-selected="activeTab === tab.key"
              class="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              :class="
                activeTab === tab.key
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
              "
              @click="activeTab = tab.key"
            >
              {{ tab.label }}
              <span
                v-if="tab.count"
                class="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200"
              >
                {{ tab.count }}
              </span>
            </button>
          </div>

          <div class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-3 pt-2">
            <div v-if="activeTab === 'layers'" class="space-y-3">
              <div class="grid grid-cols-2 gap-2">
                <el-button
                  class="!ml-0"
                  :disabled="hasLayer(WORLD_CITIES_LAYER.id)"
                  @click="handleAddLayer(WORLD_CITIES_LAYER)"
                >
                  <el-icon class="mr-1"><Plus /></el-icon>
                  世界城市
                </el-button>
                <el-button
                  class="!ml-0"
                  :disabled="hasLayer(USA_SERVICE_LAYER.id)"
                  @click="handleAddLayer(USA_SERVICE_LAYER)"
                >
                  <el-icon class="mr-1"><Plus /></el-icon>
                  美国服务
                </el-button>
              </div>

              <div
                v-if="!layerStates.length"
                class="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center"
              >
                <el-icon :size="28" class="text-slate-400"><Files /></el-icon>
                <p class="mt-2 text-sm font-medium text-slate-600">尚未加载图层</p>
                <p class="mt-1 text-xs text-slate-500">从上方选择示例数据按需加载</p>
              </div>

              <article
                v-for="state in layerStates"
                :key="state.id"
                class="rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition-shadow duration-200 hover:shadow-md"
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="flex min-w-0 items-center gap-2.5">
                    <span
                      class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600"
                    >
                      <el-icon :size="18"><Location /></el-icon>
                    </span>
                    <div class="min-w-0">
                      <p class="truncate text-sm font-medium text-slate-900" :title="state.title">
                        {{ state.title }}
                      </p>
                      <p class="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                        <span>{{ state.type === 'map-image' ? '地图服务' : '要素图层' }}</span>
                        <span class="h-1 w-1 rounded-full bg-slate-300"></span>
                        <span
                          class="inline-flex items-center gap-1"
                          :class="statusTextClass(state.status)"
                        >
                          <span
                            class="h-1.5 w-1.5 rounded-full"
                            :class="statusDotClass(state.status)"
                          ></span>
                          {{ statusLabels[state.status] }}
                        </span>
                      </p>
                    </div>
                  </div>
                  <el-tooltip content="移除图层" placement="top">
                    <el-button
                      text
                      circle
                      size="small"
                      aria-label="移除图层"
                      @click="handleRemoveLayer(state.id)"
                    >
                      <el-icon><Delete /></el-icon>
                    </el-button>
                  </el-tooltip>
                </div>

                <el-alert
                  v-if="state.error"
                  :title="state.error"
                  type="error"
                  :closable="false"
                  class="!mt-3 !rounded-lg"
                />

                <div
                  class="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5"
                >
                  <span class="text-xs font-medium text-slate-600">显示图层</span>
                  <el-switch
                    :model-value="state.visible"
                    aria-label="显示图层"
                    @change="
                      (value: string | number | boolean) =>
                        setLayerVisible(state.id, Boolean(value))
                    "
                  />
                </div>

                <div class="mt-2.5 flex items-center gap-2.5">
                  <span class="w-10 shrink-0 text-xs font-medium text-slate-600">透明度</span>
                  <el-slider
                    :model-value="state.opacity"
                    :min="0"
                    :max="1"
                    :step="0.1"
                    size="small"
                    class="min-w-0 flex-1"
                    aria-label="图层透明度"
                    @input="(value: number | number[]) => setLayerOpacity(state.id, Number(value))"
                  />
                </div>

                <div v-if="state.sublayers.length" class="mt-3 rounded-lg bg-slate-50 p-2.5">
                  <p class="mb-1.5 text-xs font-medium text-slate-600">子图层</p>
                  <el-checkbox
                    v-for="sublayer in state.sublayers"
                    :key="sublayer.id"
                    :model-value="sublayer.visible"
                    class="!mr-0 block"
                    @change="
                      (value: string | number | boolean) =>
                        setSublayerVisible(state.id, sublayer.id, Boolean(value))
                    "
                  >
                    {{ sublayer.title }}
                  </el-checkbox>
                </div>
              </article>
            </div>

            <div v-else-if="activeTab === 'query'" class="space-y-3" role="tabpanel">
              <div class="flex items-center justify-between">
                <p class="text-xs text-slate-500">共 {{ queryResults.length }} 条结果</p>
                <el-button text size="small" :disabled="!queryResults.length" @click="clearResults">
                  清空
                </el-button>
              </div>

              <el-alert
                v-if="queryError"
                :title="queryError"
                type="error"
                :closable="false"
                class="!rounded-lg"
              />

              <div
                v-if="!queryResults.length"
                class="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center"
              >
                <el-icon :size="28" class="text-slate-400"><Search /></el-icon>
                <p class="mt-2 text-sm font-medium text-slate-600">暂无查询结果</p>
                <p class="mt-1 text-xs text-slate-500">选择图层后点击地图或按当前范围查询</p>
              </div>

              <button
                v-for="record in queryResults"
                :key="record.id"
                type="button"
                class="group w-full cursor-pointer rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-colors duration-200 hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                @click="focusResult(record)"
              >
                <div class="flex items-center justify-between gap-2">
                  <p class="truncate text-xs font-semibold text-blue-700">
                    {{ record.layerTitle }}
                  </p>
                  <span
                    class="inline-flex items-center gap-1 text-[11px] text-slate-500 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                  >
                    <el-icon><Aim /></el-icon>
                    定位
                  </span>
                </div>
                <dl class="mt-1.5 space-y-0.5">
                  <div
                    v-for="(line, index) in previewAttributes(record)"
                    :key="index"
                    class="flex gap-2 text-xs"
                  >
                    <dt class="shrink-0 text-slate-500">{{ line.key }}</dt>
                    <dd class="truncate text-slate-700">{{ line.value }}</dd>
                  </div>
                </dl>
              </button>
            </div>

            <div v-else class="space-y-3" role="tabpanel">
              <div class="flex items-center justify-between">
                <p class="text-xs text-slate-500">测量记录</p>
                <el-button text size="small" :disabled="!measureRecords.length" @click="clearMeasure">
                  清除
                </el-button>
              </div>

              <div
                v-if="!measureRecords.length"
                class="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center"
              >
                <el-icon :size="28" class="text-slate-400"><Odometer /></el-icon>
                <p class="mt-2 text-sm font-medium text-slate-600">暂无测量结果</p>
                <p class="mt-1 text-xs text-slate-500">选择距离或面积后在地图上绘制</p>
              </div>

              <div
                v-for="record in measureRecords"
                :key="record.id"
                class="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm"
              >
                <span class="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                  <span
                    class="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600"
                  >
                    <el-icon :size="14"><Odometer /></el-icon>
                  </span>
                  {{ measureLabels[record.mode] }}
                </span>
                <span class="font-mono text-sm font-semibold text-slate-900">{{ record.text }}</span>
              </div>

              <div class="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
                当前绘制图形：{{ drawRecords.length }} 个
              </div>
            </div>
          </div>
        </aside>
      </transition>
    </div>
  </div>
</template>

<style scoped>
.map-page {
  --el-color-primary: #2563eb;
  --el-color-primary-light-3: #60a5fa;
  --el-color-primary-light-5: #93c5fd;
  --el-color-primary-light-7: #bfdbfe;
  --el-color-primary-light-8: #dbeafe;
  --el-color-primary-light-9: #eff6ff;
  --el-color-primary-dark-2: #1d4ed8;
}

.map-chrome {
  border: 1px solid rgba(226, 232, 240, 0.9);
  background-color: rgba(255, 255, 255, 0.92);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
}

.map-tool {
  position: relative;
  display: flex;
  width: 2.75rem;
  height: 2.75rem;
  align-items: center;
  justify-content: center;
  border-radius: 0.75rem;
  color: #475569;
  cursor: pointer;
  transition:
    color 150ms ease,
    background-color 150ms ease,
    box-shadow 150ms ease;
}

.map-tool:hover {
  background-color: #f1f5f9;
  color: #2563eb;
}

.map-tool:focus-visible {
  outline: 2px solid #3b82f6;
  outline-offset: 2px;
}

.map-tool.is-active {
  background-color: #eff6ff;
  color: #1d4ed8;
  box-shadow: inset 0 0 0 1px #bfdbfe;
}

.map-tool__badge {
  position: absolute;
  top: 2px;
  right: 2px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 9999px;
  background-color: #2563eb;
  color: #ffffff;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  text-align: center;
}

.map-panel-enter-active,
.map-panel-leave-active {
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}

.map-panel-enter-from,
.map-panel-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.98);
}

@media (prefers-reduced-motion: reduce) {
  .map-panel-enter-active,
  .map-panel-leave-active,
  .map-tool {
    transition: none;
  }
}
</style>

<style>
.map-popover.el-popover {
  border-radius: 14px;
  border-color: rgba(226, 232, 240, 0.9);
  box-shadow: 0 18px 40px -20px rgba(15, 23, 42, 0.35);
}
</style>
