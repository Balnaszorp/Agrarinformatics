//Adat

var startDate = '2026-09-08'; 
var endDate = '2026-11-01';
var roi = ee.FeatureCollection('projects/ee-szacsbalint/assets/tabla_wgs84');
var filteredCollection = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(roi)
  .filterDate(startDate, endDate);

function addIndices(image) {
  var ndvi = image.normalizedDifference(['B8', 'B4']).rename('NDVI');
  var ndmi = image.normalizedDifference(['B8', 'B11']).rename('NDMI');
  return image.addBands([ndvi, ndmi]);
}

filteredCollection = filteredCollection.map(addIndices);

var evaluateCloudOnROI = function(image) {
  var scl = image.select('SCL');

  var cloudMask = scl.eq(3).or(scl.eq(7)).or(scl.eq(8)).or(scl.eq(9)).or(scl.eq(10));
  
  var cloudStats = cloudMask.reduceRegion({
    reducer: ee.Reducer.sum(),
    geometry: roi,
    scale: 20,
    maxPixels: 1e9
  });
  
  var cloudPixels = ee.Number(cloudStats.get('SCL'));
  cloudPixels = ee.Algorithms.If(cloudPixels, cloudPixels, 0);
  cloudPixels = ee.Number(cloudPixels);

  var flag = cloudPixels.eq(0); 
  var dateStr = ee.Date(image.get('system:time_start')).format('YYYY-MM-dd');
  
  return image.set({
    'cloud_pixel_count': cloudPixels,
    'cloud_flag': flag,
    'formatted_date': dateStr
  });
};

var processedCollection = filteredCollection.map(evaluateCloudOnROI);
var sortedCollection = processedCollection.sort('system:time_start');

var zeroCloudCollection = sortedCollection.filter(ee.Filter.eq('cloud_flag', 1));
var cloudyCollection = sortedCollection.filter(ee.Filter.eq('cloud_flag', 0));

print('Összes felvétel:', sortedCollection.size());
print('Felhőmentes dátumok:', zeroCloudCollection.aggregate_array('formatted_date'));

// CSV Tábla
var bufferedRoi = ee.FeatureCollection(roi).map(function(f) {
  return f.buffer(-10);
});

var timeSeries = zeroCloudCollection.map(function(image) {
  var date = image.get('formatted_date');
  

  var stats = image.select(['NDVI', 'NDMI']).reduceRegions({
    collection: bufferedRoi,
    reducer: ee.Reducer.median().combine({
      reducer2: ee.Reducer.stdDev(),
      sharedInputs: true
    }),
    scale: 10
  });
  
  return stats.map(function(f) {
    return f.set('date', date);
  });
}).flatten();


//Térképi megjelenítés

Map.centerObject(roi, 13.5);

var s2Vis = {
  bands: ['B4', 'B3', 'B2'],
  min: 0,
  max: 3000
};

var ndviVis = {min: 0, max: 0.8, palette: ['brown', 'yellow', 'green']};

var oszi_ndmi_mean = zeroCloudCollection.select('NDMI').mean().clip(roi);
var oszi_ndvi_mean = zeroCloudCollection.select('NDVI').mean().clip(roi);
Map.addLayer(oszi_ndvi_mean, ndviVis, 'Őszi NDVI atlag');

//Vizuális kiértékelés/ellenőrzés
var imgList = filteredCollection.toList(filteredCollection.size());
var img = ee.Image(imgList.get(2))
Map.addLayer(img.clip(roi), s2Vis, 'Felhő check')



// Kép és Tábla export

Export.image.toDrive({
  image: oszi_ndvi_mean,
  scale: 10,
  folder: 'GEE_Export',
  description: 'Oszi_NDVI_atlag',
  fileFormat: 'GeoTIFF',
  region: roi,
  maxPixels: 1e13
});

Export.image.toDrive({
  image: oszi_ndmi_mean,
  scale: 20,
  folder: 'GEE_Export',
  description: 'Oszi_NDMI_atlag',
  fileFormat: 'GeoTIFF',
  region: roi,
  maxPixels: 1e13
});

Export.table.toDrive({
  collection: timeSeries,
  folder: 'GEE_Export',
  description: 'Biharkeresztes_S2_NDVI_NDMI_idosor',
  fileFormat: 'CSV',
  selectors: ['id', 'date', 'NDVI_median', 'NDVI_stdDev', 'NDMI_median', 'NDMI_stdDev']
});
