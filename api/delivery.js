const studio = require('./transform');
module.exports = (req,res) => studio.deliveryHandler(req,res,'delivery');
module.exports.config = {api:{bodyParser:false}};
