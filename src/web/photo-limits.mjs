export const maxPhotos = 8
export const maxJpegBytes = 4 * 1024 * 1024
export const maxMealDescription = 1500

const day=86400000
export const limits={meal:{age:day,count:10,bytes:20000000},chat:{age:30*day,count:Infinity,bytes:50000000}}
