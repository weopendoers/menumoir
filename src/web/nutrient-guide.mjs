import {nutrients,categories} from './nutrients.mjs'
import {icon} from './ui.mjs'

// Each entry pairs an English explanation with its Simplified Chinese translation.
export const guide = {
  kcal: ['热量','Measures energy from food. A sustained shortfall can cause fatigue and weight loss. Persistent excess can increase body weight.','衡量食物提供的能量。长期摄入不足可能导致疲劳和体重下降，持续过量则可能使体重增加。'],
  protein: ['蛋白质','Provides amino acids for muscle, tissue repair and immune function. Consistently low intake can contribute to muscle loss. Needs vary with body size, activity and health.','提供肌肉、组织修复和免疫所需的氨基酸。长期摄入不足可能加速肌肉流失。需求取决于体型、活动量和健康状况。'],
  carbs: ['碳水化合物','Includes starches, sugars and fiber. Digestible carbs supply energy. Food quality and portion size matter, especially for blood glucose.','包括淀粉、糖和膳食纤维。可消化的碳水提供能量。食物来源和份量很重要，尤其在关注血糖时。'],
  fat: ['脂肪','Provides energy, essential fatty acids and helps absorb vitamins A, D, E and K. Very low intake can reduce those benefits. Fat type matters for heart health.','提供能量和必需脂肪酸，并帮助吸收维生素 A、D、E 和 K。摄入过低会影响这些作用。脂肪的种类关系到心血管健康。'],
  fiber: ['膳食纤维','Plant carbohydrates that support regular bowel movements. Low intake can contribute to constipation. A sudden increase can cause gas or bloating.','来自植物、支持排便规律的碳水化合物。摄入不足可能引起便秘，突然增加则可能胀气。'],
  solubleFiber: ['可溶性纤维','The fraction of fiber that dissolves in water. Some types can help lower LDL cholesterol and slow glucose absorption. Increase gradually to limit bloating.','能溶于水的膳食纤维。某些类型有助于降低 LDL 胆固醇，并减缓葡萄糖吸收。逐步增加可减少腹胀。'],
  sugar: ['总糖','Includes naturally occurring and added sugars. Consider where it comes from. Whole fruit also provides fiber, while sugary drinks can raise added sugar quickly.','包括食物天然含有的糖和添加糖。解读时要看来源。完整水果还含有纤维，甜饮料则容易迅速增加添加糖摄入。'],
  addedSugar: ['添加糖','Sugar added during processing or preparation. Frequent high intake can crowd out nutrient-rich foods and contribute to tooth decay. There is no minimum intake goal.','在加工或制作中加入的糖。经常摄入过多可能挤占富含营养的食物，并增加龋齿风险。没有最低摄入目标。'],
  saturatedFat: ['饱和脂肪','Found in foods such as butter, fatty meats and coconut oil. Replacing some with unsaturated fat can help lower LDL cholesterol.','常见于黄油、肥肉和椰子油等。用不饱和脂肪替代其中一部分，有助于降低 LDL 胆固醇。'],
  transFat: ['反式脂肪','A fat that can raise LDL cholesterol and increase heart disease risk. There is no minimum intake goal.','可能升高 LDL 胆固醇、增加心脏病风险的一类脂肪。没有最低摄入目标。'],
  cholesterol: ['膳食胆固醇','A sterol found in animal foods. Effects on blood cholesterol vary. Consider the overall diet, including saturated fat.','动物性食物中的一种固醇。对血液胆固醇的影响因人而异，应结合整体饮食及饱和脂肪摄入解读。'],
  monoFat: ['单不饱和脂肪','Found in olive oil, avocados and many nuts. It can improve the fat profile of a meal when used in place of saturated fat.','常见于橄榄油、牛油果和多种坚果。用它替代饱和脂肪，可以改善一餐的脂肪构成。'],
  polyFat: ['多不饱和脂肪','A family of fats that includes essential omega-3 and omega-6 fats. Replacing saturated fat with these fats can help lower LDL cholesterol.','包含必需的欧米伽-3 和欧米伽-6 脂肪酸。用这类脂肪替代饱和脂肪，有助于降低 LDL 胆固醇。'],
  omega3: ['欧米伽-3 脂肪酸总量','A family of fats used in cell membranes. ALA, EPA and DHA have different food sources and roles. Check the individual forms as well as the total.','构成细胞膜的一类脂肪酸。ALA、EPA 和 DHA 的食物来源与作用不同，解读时应同时看总量和各类型。'],
  omega3Ala: ['欧米伽-3（α-亚麻酸）','An essential omega-3 fat found in flax, chia and walnuts. The body converts only a small fraction to EPA and DHA.','亚麻籽、奇亚籽和核桃中的必需脂肪酸。人体只能将其中少量转化为 EPA 和 DHA。'],
  omega3EpaDha: ['欧米伽-3（EPA 与 DHA）','Long-chain fats found in oily fish and some algae. DHA is a component of the brain and retina. High-dose supplements can have drug interactions.','常见于油性鱼类和部分藻类的长链脂肪酸。DHA 是大脑和视网膜的组成成分。高剂量补充剂可能与药物相互作用。'],
  omega6Linoleic: ['欧米伽-6（亚油酸）','An essential fatty acid found in seeds, nuts and vegetable oils. It supports cell membranes and skin. Severe overall fat restriction can reduce intake.','种子、坚果和植物油中的必需脂肪酸，支持细胞膜和皮肤功能。极严格限制脂肪可能导致摄入不足。'],
  water: ['食物中的水分','Moisture in meals contributes to hydration. This figure covers food only, so use it as a description of the meals.','餐食中的水分有助于补充体液。此数值仅涵盖食物，用于了解餐食本身。'],
  caffeine: ['咖啡因','A stimulant in coffee, tea, chocolate and some drinks. Larger or late doses may disrupt sleep or cause jitters. Sensitivity varies.','咖啡、茶、巧克力及部分饮料中的兴奋性成分。摄入量较大或时间较晚可能影响睡眠或导致心慌，敏感程度因人而异。'],
  sodium: ['钠','Supports fluid balance, nerves and muscles. Frequent high intake can raise blood pressure. Sauces, broths and packaged foods can contribute substantial amounts.','支持体液平衡、神经和肌肉功能。经常摄入过多可能升高血压。酱汁、汤底和包装食品可能含有大量钠。'],
  potassium: ['钾','Supports nerves, muscles and blood pressure regulation. Habitually low intake can work against blood pressure control. High blood potassium is a concern with some kidney conditions or medicines.','支持神经、肌肉和血压调节。长期摄入偏低可能不利于血压控制。部分肾脏疾病或药物可能导致血钾过高。'],
  calcium: ['钙','Builds bones and helps muscles contract. Long-term shortfalls can weaken bones. High intakes, particularly from supplements, may increase kidney stone risk.','构成骨骼并帮助肌肉收缩。长期不足可能削弱骨骼。摄入过多，尤其来自补充剂时，可能增加肾结石风险。'],
  iron: ['铁','Helps red blood cells carry oxygen. Persistent low intake can contribute to iron-deficiency anemia. Excess from supplements can be harmful.','帮助红细胞运输氧气。长期摄入不足可能引起缺铁性贫血，过量服用铁补充剂可能有害。'],
  magnesium: ['镁','Supports muscles, nerves and many enzymes. Persistent shortfalls can reduce magnesium status. Too much from supplements can cause diarrhea.','支持肌肉、神经和多种酶的功能。长期摄入不足会影响体内镁水平。补充剂摄入过多可能引起腹泻。'],
  zinc: ['锌','Supports immunity and wound healing. Low intake can impair these functions. Too much supplemental zinc over time can cause copper deficiency.','支持免疫和伤口愈合。摄入不足会影响这些功能。长期过量补锌可能导致缺铜。'],
  phosphorus: ['磷','Helps build bones and is part of the molecules cells use to transfer energy. High intake can be a concern for people with certain kidney conditions.','参与骨骼构成，也是细胞传递能量所用分子的组成成分。某些肾脏疾病患者需要关注过高的摄入量。'],
  iodine: ['碘','Needed to make thyroid hormones. Both persistent low intake and excess can disrupt thyroid function. Seaweed and supplements can contain concentrated amounts.','是合成甲状腺激素所必需的。长期摄入不足或过多均可能影响甲状腺功能。海藻和补充剂的碘含量可能很高。'],
  selenium: ['硒','Supports thyroid and antioxidant enzymes. Low intake can limit these functions. Sustained excess may cause brittle nails or hair loss.','支持甲状腺和抗氧化酶功能。摄入不足会影响这些功能，长期过量可能导致指甲脆裂或脱发。'],
  copper: ['铜','Needed for iron metabolism and connective tissue. Deficiency can contribute to anemia. Sustained excess can harm the liver.','参与铁代谢和结缔组织形成。缺铜可能引起贫血，持续过量可能损害肝脏。'],
  manganese: ['锰','Helps enzymes involved in metabolism and bone formation. Deficiency is rare. Excess exposure can harm the nervous system.','协助参与代谢和骨骼形成的酶。缺乏较少见，过度暴露可能损害神经系统。'],
  vitaminA: ['维生素 A','Supports vision and immunity. Deficiency can impair night vision. Too much preformed vitamin A can damage the liver and is especially concerning in pregnancy.','支持视力和免疫功能。缺乏可能影响夜间视力。预成型维生素 A 过量可能损伤肝脏，孕期尤其需要关注。'],
  vitaminC: ['维生素 C','Helps make collagen and absorb iron from plants. A severe, sustained shortfall can cause scurvy. Large supplement doses can upset digestion.','帮助合成胶原蛋白并促进植物来源铁的吸收。长期严重不足可能引起坏血病。大剂量补充可能造成消化不适。'],
  vitaminD: ['维生素 D','Helps absorb calcium and supports bones. Long-term deficiency can weaken bones. Excess from supplements can raise blood calcium. Sun exposure also affects vitamin D status.','帮助钙吸收，支持骨骼健康。长期缺乏可能削弱骨骼。补充剂过量可能使血钙升高。日晒也会影响体内维生素 D 水平。'],
  vitaminE: ['维生素 E','An antioxidant that protects cells. Severe deficiency can affect nerves and muscles. Large supplemental doses can increase bleeding risk.','保护细胞的抗氧化物。严重缺乏可能影响神经和肌肉，大剂量补充可能增加出血风险。'],
  vitaminK: ['维生素 K','Helps blood clot and supports bone proteins. Deficiency can increase bleeding. People taking warfarin need a consistent intake.','帮助凝血并支持骨骼蛋白功能。缺乏可能增加出血风险。服用华法林的人需要保持摄入稳定。'],
  vitaminB1: ['维生素 B1（硫胺素）','Helps turn food into energy and supports nerves. Severe deficiency can harm the heart and nervous system.','帮助将食物转化为能量，并支持神经功能。严重缺乏可能损害心脏和神经系统。'],
  vitaminB2: ['维生素 B2（核黄素）','Helps enzymes release energy from food. Deficiency can cause cracked mouth corners and a sore throat.','帮助酶从食物中释放能量。缺乏可能导致口角开裂和咽喉痛。'],
  vitaminB3: ['烟酸（维生素 B3）','Supports energy metabolism. Severe deficiency causes pellagra. High supplement doses can cause flushing or liver injury.','支持能量代谢。严重缺乏可引起糙皮病。大剂量补充可能引起潮红或肝损伤。'],
  vitaminB5: ['泛酸（维生素 B5）','Helps make coenzyme A, which cells use to process fats and other fuels. Deficiency is rare. Very high supplement doses may cause diarrhea.','帮助合成辅酶 A，细胞借此处理脂肪和其他能量来源。缺乏较少见，极高剂量补充可能引发腹泻。'],
  vitaminB6: ['维生素 B6','Helps process amino acids and make neurotransmitters. Low levels can contribute to anemia. Long-term high supplement doses can damage nerves.','参与氨基酸代谢和神经递质合成。缺乏可能引起贫血。长期大剂量补充可能损伤神经。'],
  vitaminB12: ['维生素 B12','Supports nerves and red blood cell formation. Deficiency can cause anemia or nerve damage. Absorption problems can also lower levels.','支持神经功能和红细胞形成。缺乏可能导致贫血或神经损伤。吸收障碍也可能使体内水平偏低。'],
  folate: ['叶酸','Supports DNA synthesis and cell division. Low folate can cause anemia and increases neural tube defect risk in early pregnancy. Excess folic acid can mask B12-related anemia.','支持 DNA 合成和细胞分裂。缺乏可能引起贫血，并增加孕早期胎儿神经管缺陷风险。合成叶酸过量可能掩盖维生素 B12 缺乏所致的贫血。'],
  choline: ['胆碱','Helps build cell membranes and supports liver and nerve function. Very low intake can harm the liver. High supplemental intake can cause a fishy body odor.','帮助构成细胞膜，并支持肝脏和神经功能。摄入过低可能损害肝脏，大剂量补充可导致鱼腥体味。'],
  biotin: ['生物素（维生素 B7）','Helps enzymes process fats and other nutrients. Deficiency is rare. High supplement doses can interfere with laboratory tests.','帮助酶处理脂肪和其他营养素。缺乏较少见。大剂量补充可能干扰化验结果。'],
}

const copy = {
  en: {
    title:'Nutrient guide',
    context:'Targets and label references give you a point of comparison. Limits are ceilings. Look for patterns over several days. Missing values mean unknown.',
    groups:categories,
    sources:'Sources', fda:'FDA Daily Values', nih:'NIH nutrient fact sheets',
  },
  zh: {
    title:'营养素指南',
    context:'每日目标和营养标签参考值可用于比较。标为上限的数值应尽量不超过。请结合多日趋势判断，缺失值表示未知。',
    groups:['能量和宏量营养素','其他营养成分','矿物质','维生素和胆碱'],
    sources:'资料来源', fda:'美国 FDA 每日参考值', nih:'美国 NIH 营养素资料',
  },
}

function nameFor(key,language) {
  const name=nutrients[key].name
  if(language==='en')return name
  const english=key==='carbs'?'Carbs (Carbohydrates)':name
  return `${guide[key][0]} <span class="guide-english" lang="en">${english}</span>`
}

function languageOptions(language) {
  const zh=language==='zh'
  return `<div class="seg guide-language" role="group" aria-label="Language / 语言">
    <button type="button" lang="en" data-language="en" aria-pressed="${!zh}" class="${zh?'':'active'}">English</button>
    <button type="button" lang="zh-Hans" data-language="zh" aria-pressed="${zh}" class="${zh?'active':''}">中文</button>
  </div>`
}

export function nutrientExplanation(key,language) {
  const zh=language==='zh'
  return `<div class="nutrient-explain-head">
    <h3 lang="${zh?'zh-Hans':'en'}">${nameFor(key,language)}</h3>
    ${languageOptions(language)}
    </div>
    <p lang="${zh?'zh-Hans':'en'}">${guide[key][zh?2:1]}</p>
    <button type="button" class="link after" data-metric="${key}" lang="${zh?'zh-Hans':'en'}">${icon('ChevronRight',15)}${zh?'查看趋势':'View trends'}</button>`
}

export function guideContent(language) {
  const zh=language==='zh'
  const t=copy[language]
  return `<section class="guide-content" lang="${zh?'zh-Hans':'en'}">
    <div class="guide-intro"><p>${t.context}</p>${languageOptions(language)}</div>
    ${categories.map((group,index)=>`<details class="guide-group"${index===0?' open':''}><summary><span>${t.groups[index]}${zh?` <span class="guide-english" lang="en">${group}</span>`:''}</span>${icon('ChevronDown',15)}</summary>
      <dl>${Object.entries(nutrients).filter(([,n])=>n.group===group).map(([key,n])=>{
        return `<dt>${nameFor(key,language)} <small>${n.unit}</small></dt><dd>${guide[key][zh?2:1]}</dd>`
      }).join('')}</dl></details>`).join('')}
    <p class="guide-sources">${t.sources} · <a href="https://www.fda.gov/food/nutrition-facts-label/daily-value-nutrition-and-supplement-facts-labels" target="_blank" rel="noopener noreferrer">${t.fda}</a> · <a href="https://ods.od.nih.gov/factsheets/list-all/" target="_blank" rel="noopener noreferrer">${t.nih}</a></p>
  </section>`
}

export const guideTitle=language=>copy[language].title
