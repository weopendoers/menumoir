// Display order, labels, units and optional FDA Daily Values. Limits are not targets.
const groups = {
  'Energy and macros': {
    kcal: ['Calories','kcal',2000], protein: ['Protein','g',50], carbs: ['Carbs','g',275], fat: ['Fat','g',78],
  },
  'Other nutrients': {
    fiber: ['Fiber','g',28], solubleFiber: ['Soluble fiber','g',null,'range'],
    sugar: ['Total sugars','g'], addedSugar: ['Added sugars','g',50,'limit'],
    saturatedFat: ['Saturated fat','g',20,'limit'], transFat: ['Trans fat','g',null,'minimize'],
    cholesterol: ['Cholesterol','mg',300,'referenceLimit'],
    monoFat: ['Monounsaturated fat','g',null,'flexible'], polyFat: ['Polyunsaturated fat','g',null,'flexible'],
    omega3: ['Omega-3 (total)','g'], omega3Ala: ['Omega-3 (ALA)','g'],
    omega3EpaDha: ['Omega-3 (EPA + DHA)','mg',null,'range'], omega6Linoleic: ['Omega-6 (linoleic acid)','g'],
    water: ['Water in food','g'], caffeine: ['Caffeine','mg',null,'limit'],
  },
  'Minerals': {
    sodium: ['Sodium','mg',2300,'limit'], potassium: ['Potassium','mg',4700], calcium: ['Calcium','mg',1300],
    iron: ['Iron','mg',18], magnesium: ['Magnesium','mg',420], zinc: ['Zinc','mg',11], phosphorus: ['Phosphorus','mg',1250],
    iodine: ['Iodine','mcg',150], selenium: ['Selenium','mcg',55], copper: ['Copper','mg',0.9], manganese: ['Manganese','mg',2.3],
  },
  'Vitamins and choline': {
    vitaminA: ['Vitamin A','mcg RAE',900], vitaminC: ['Vitamin C','mg',90], vitaminD: ['Vitamin D','mcg',20],
    vitaminE: ['Vitamin E','mg',15], vitaminK: ['Vitamin K','mcg',120], vitaminB1: ['Vitamin B1','mg',1.2],
    vitaminB2: ['Vitamin B2','mg',1.3], vitaminB3: ['Niacin','mg NE',16], vitaminB5: ['Pantothenic acid','mg',5],
    vitaminB6: ['Vitamin B6','mg',1.7], vitaminB12: ['Vitamin B12','mcg',2.4],
    folate: ['Folate','mcg DFE',400], choline: ['Choline','mg',550], biotin: ['Biotin','mcg',30],
  },
}
export const nutrients = Object.fromEntries(Object.entries(groups).flatMap(([group,items]) =>
  Object.entries(items).map(([key,[name,unit,reference,kind]]) => [key,{
    group,name,unit,reference:reference??undefined,limit:kind==='limit'||kind==='referenceLimit'||undefined,kind,
  }])))
// A limit has only an upper end, so it keeps one amount.
export const takesRange = key => !nutrients[key].limit&&nutrients[key].kind!=='minimize'
export const categories = Object.keys(groups)
