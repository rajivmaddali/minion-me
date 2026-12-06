const studio = require('./transform');
module.exports = (req,res) => studio.deliveryHandler(req,res,'worker');
module.exports.config = {api:{bodyParser:false}};
